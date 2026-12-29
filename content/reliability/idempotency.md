### Idempotency key

`@nestjs/idempotency` membuat route, mutasi GraphQL, dan message handler aman untuk dicoba ulang: setiap `Idempotency-Key` menjalankan handler satu kali, dan percobaan ulang mendapatkan hasilnya.

Seorang pelanggan toko online makanan dan perlengkapan kucing membayar kibble salmon dan pasir kucing di aplikasi seluler toko tersebut, melalui ponsel di dalam kereta. Aplikasi mengirimkan `POST /orders/ord_1001/pay`. Server menagih kartu melalui payment provider, tetapi response tidak pernah sampai ke ponsel. Aplikasi tidak dapat membedakan request yang hilang dari response yang hilang, sehingga aplikasi mencoba ulang. Tanpa perlindungan, percobaan ulang tersebut akan bermasalah dengan salah satu dari dua cara:

- Request tiba setelah request pertama selesai. Pesanan sudah berstatus `paid`, sehingga pelanggan menerima error untuk pembayaran yang sebenarnya berhasil.
- Request tiba saat request pertama masih menunggu payment provider. Kedua request lolos pemeriksaan "apakah pesanan masih tertunda?", dan kartu ditagih dua kali.

Sebuah **idempotency key** memperbaiki keduanya. Klien menghasilkan kunci unik untuk setiap upaya pembayaran dan mengirimkannya di header `Idempotency-Key` pada setiap percobaan ulang. Server menjalankan handler sekali per kunci, menyimpan hasilnya, dan menjawab setiap percobaan ulang dengan hasil tersebut. `@nestjs/idempotency` mengimplementasikan ini untuk HTTP route, mutasi GraphQL, dan microservice handler dengan satu decorator, `@Idempotent()`. Perilaku HTTP-nya mengikuti [draf header Idempotency-Key](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) IETF.

Dalam tutorial ini, Anda akan membuat endpoint pembayaran menjadi idempoten, mengajarkan aplikasi seluler untuk mencoba ulang dengan aman, memindahkan kunci ke PostgreSQL (atau ke Redis), mengenkripsi tanda terima yang tersimpan, melindungi mutasi GraphQL, dan menduplikasi ulang event `order.paid` yang dikonsumsi oleh layanan pengiriman.

#### Prasyarat

Tutorial ini dimulai dari API pesanan toko, yang sudah memiliki:

- Sebuah `OrdersModule` dengan `OrdersService` dan `OrdersController`. Sebuah `Order` memiliki `id`, `userId`, `items`, `total` dalam sen, dan `status` berupa `'pending'`, `'paid'`, `'shipped'`, atau `'refunded'`.
- Sebuah `PaymentProviderClient` yang membungkus SDK milik payment provider. Client ini melempar `HttpException` 402 saat kartu ditolak, dan `ServiceUnavailableException` (503) saat provider sedang tidak tersedia.
- Sebuah `AuthGuard` yang memvalidasi bearer token dan menetapkan `req.user` (lihat [Autentikasi](/security/authentication#menerbitkan-token-ke-aplikasi-mobile)), serta parameter decorator `@CurrentUser()` yang membacanya.
- Sebuah `ValidationPipe` global, dan TCP client untuk layanan pengiriman, yang didaftarkan sebagai `SHIPPING_SERVICE`.
- Datanya berada di PostgreSQL, melalui Drizzle, dengan basis data yang didaftarkan oleh `@nestjs/drizzle` (lihat [Drizzle](/data/drizzle)). Menggunakan TypeORM? [Simpan kunci di PostgreSQL](/reliability/idempotency#simpan-key-di-postgresql) diakhiri dengan store untuk TypeORM.

Ini adalah method yang perlu kita lindungi:

```typescript
@@filename(orders/orders.service)
async pay(orderId: string, user: User, dto: PayOrderDto): Promise<PaymentReceipt> {
  const order = this.ordersRepository.findOwned(orderId, user.id);
  if (order.status !== 'pending') {
    throw new ConflictException(`Order ${order.id} is already ${order.status}`);
  }
  const charge = await this.paymentProviderClient.charge({
    amount: order.total,
    paymentMethod: dto.paymentMethod,
    reference: order.id,
  });
  this.ordersRepository.markPaid(order.id);
  this.shipping.emit('order.paid', {
    eventId: `order-paid:${order.id}`,
    orderId: order.id,
  });

  return {
    orderId: order.id,
    receiptId: charge.id,
    amount: charge.amount,
    cardLast4: charge.cardLast4,
    paidAt: charge.createdAt,
  };
}
```

Pemeriksaan status tidak dapat menghentikan penagihan ganda dengan sendirinya: dua request yang tiba bersamaan sama-sama melihat `pending` sebelum salah satunya mencapai `markPaid()`.

Instal package tersebut:

```bash
$ npm i --save @nestjs/idempotency
```

#### Jadikan endpoint pembayaran idempoten

Daftarkan `IdempotencyModule` satu kali, di root module:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import type { User } from './orders/order.js';
import { OrdersModule } from './orders/orders.module.js';

@Module({
  imports: [
    IdempotencyModule.forRoot({
      // Runs after guards, so req.user is set. Keys never collide across users.
      scope: (req: { user?: User }) => req.user?.id,
    }),
    OrdersModule,
  ],
})
export class AppModule {}
```

Module ini bersifat global. Module ini mendaftarkan satu interceptor di seluruh aplikasi, yang tidak melakukan apa pun untuk handler yang tidak ditandai dengan `@Idempotent()`, sehingga tidak ada route lain yang berubah perilakunya.

`scope` memberikan namespace tersendiri untuk kunci setiap pengguna. Tanpanya, semua klien berbagi satu namespace, dan kunci yang dipilih oleh satu pengguna dapat memutar ulang tanda terima pengguna lain. Dengannya, Alice dan Bob dapat sama-sama mengirim `Idempotency-Key: 1` tanpa pernah melihat hasil satu sama lain. Karena guard berjalan sebelum interceptor, `req.user` sudah diatur saat `scope` berjalan, dan request yang tidak terautentikasi ditolak sebelum dapat menggunakan kunci. Jika pengguna yang sudah masuk memanggil handler `@Idempotent()` yang tidak memiliki `scope`, module akan mencatat peringatan, satu kali untuk setiap handler. Di tempat satu namespace bersama memang disengaja, seperti webhook yang kuncinya menggunakan event id dari provider, atur `scope: false`.

Sekarang tandai handler tersebut:

```typescript
@@filename(orders/orders.controller)
import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { AuthGuard } from '../auth/auth.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { PayOrderDto } from './dto/pay-order.dto.js';
import type { User } from './order.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post(':id/pay')
  @Idempotent({ required: true })
  pay(
    @Param('id') id: string,
    @Body() dto: PayOrderDto,
    @CurrentUser() user: User,
  ) {
    return this.ordersService.pay(id, user, dto);
  }
}
```

`required: true` menolak request tanpa kunci dengan error 400 `IDEMPOTENCY_KEY_REQUIRED`, sebelum handler berjalan. Pembayaran tanpa kunci tidak dapat dicoba ulang dengan aman, sehingga lebih baik menolaknya daripada menagih kartu tanpa perlindungan.

Berikut adalah yang terjadi pada request yang membawa kunci:

1. Interceptor menghitung **fingerprint** dari request: hash SHA-256 dari scope, method, URL (yang mencakup id pesanan), dan body, dengan kunci objek yang diurutkan.
2. Interceptor secara atomik mengambil kunci (lock) pada **record key** `<scope>:<key>`, misalnya `usr_alice:5e0f6d0e-…`. Jika sebuah record sudah ada, handler tidak berjalan (lihat tabel di bawah). Saat handler berjalan, interceptor terus memperpanjang lock, sehingga handler yang lambat tidak pernah kehilangannya akibat percobaan ulang.
3. Handler berjalan. Ketika selesai, lock berubah menjadi record yang selesai yang menyimpan response: kode status, body, dan header dari allowlist pendek (`Location`, `Content-Type`, `Content-Language`, `Content-Location`, `ETag`, dan `Last-Modified`) jika handler atau middleware mengaturnya. Header tersebut mendeskripsikan body yang tersimpan, sehingga percobaan ulang yang dikirim dengan `Accept-Language` lain tetap mendapatkan `Content-Language` milik body yang tersimpan. Cookie, CORS, dan header rate-limit adalah milik request asli dan tidak pernah diputar ulang.

Setiap request berikutnya dengan kunci yang sama mendapatkan salah satu dari jawaban berikut:

| Situasi                                 | Response                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| Request pertama masih berjalan          | 409 `IDEMPOTENCY_KEY_IN_USE`, dengan header `Retry-After`                                  |
| Request pertama telah selesai           | Status dan body yang tersimpan, ditambah `Idempotent-Replayed: true`. Handler tidak jalan. |
| Kunci sama, tetapi body atau URL berbeda | 422 `IDEMPOTENCY_KEY_REUSED`                                                               |

Error juga dapat disimpan. [Sesuaikan TTL dan penanganan kegagalan](/reliability/idempotency#menyesuaikan-ttl-dan-penanganan-kegagalan) membahas error mana saja yang disimpan.

Karena interceptor bersifat global, interceptor ini berjalan di luar interceptor milik controller dan handler Anda. Body yang tersimpan persis seperti yang diterima klien, setelah serializer dan interceptor lain berjalan, dan pemutaran ulang melewati semuanya. Pipe berjalan di dalamnya, sehingga 400 dari `ValidationPipe` disimpan seperti error klien lainnya. Interceptor global lainnya adalah hal yang berbeda, sebagaimana dijelaskan pada daftar periksa produksi.

Sampai Anda [menyimpan kunci di PostgreSQL](/reliability/idempotency#simpan-key-di-postgresql), record berada di memori, di `InMemoryIdempotencyStore` default. Itu tidak masalah untuk satu instance dalam pengembangan, tetapi setiap instance API memiliki record sendiri, dan record tersebut hilang saat restart. Saat `NODE_ENV` bernilai `production`, aplikasi menolak untuk dimulai dengan cara ini, dengan error yang menjelaskan cara mendaftarkan store.

#### Kirim key dari aplikasi seluler

Server hanya dapat melakukan deduplikasi terhadap apa yang dikirim klien secara konsisten. Aplikasi mengikuti dua aturan:

- Aplikasi membuat key saat pelanggan mengetuk **Pay**, bukan sekali per request. Setiap percobaan ulang pembayaran tersebut mengirimkan key yang sama, bahkan setelah aplikasi dihentikan dan dijalankan kembali, sehingga key disimpan bersama pembayaran yang tertunda.
- Aplikasi membuat key baru hanya untuk keputusan baru oleh pelanggan, seperti memilih kartu lain setelah penolakan. Mengirimkan key lama dengan body yang berbeda menghasilkan 422.

```typescript
@@filename(mobile/pay-order)
export interface Receipt {
  orderId: string;
  receiptId: string;
  amount: number;
  cardLast4: string;
  paidAt: string;
}

export interface PendingPayment {
  orderId: string;
  paymentMethod: string;
  idempotencyKey: string;
}

export class PaymentError extends Error {
  constructor(
    readonly status: number,
    readonly body: { code?: string; message?: string },
  ) {
    super(body.message ?? `Payment failed with status ${status}`);
  }
}

// Call when the customer taps "Pay", and save the result with the order
// (for example in AsyncStorage). Retries, even after an app restart, reuse it.
export function startPayment(orderId: string, paymentMethod: string): PendingPayment {
  return { orderId, paymentMethod, idempotencyKey: crypto.randomUUID() };
}

export async function payOrder(
  apiUrl: string,
  token: string,
  payment: PendingPayment,
  maxAttempts = 5,
): Promise<Receipt> {
  for (let attempt = 1; ; attempt++) {
    const backoff = 250 * 2 ** (attempt - 1);
    let res: Response;
    try {
      res = await fetch(`${apiUrl}/orders/${payment.orderId}/pay`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': payment.idempotencyKey,
        },
        body: JSON.stringify({ paymentMethod: payment.paymentMethod }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      // No response: the card may or may not have been charged. Same key, try again.
      if (attempt >= maxAttempts) {
        throw err;
      }
      await sleep(backoff);
      continue;
    }
    if (res.ok) {
      return res.json(); // the first result, even if Idempotent-Replayed: true
    }
    const body = await res.json().catch(() => ({})); // a proxy's 502 page isn't JSON
    const retryable =
      res.status >= 500 || // the server released the key
      res.status === 429 ||
      body.code === 'IDEMPOTENCY_KEY_IN_USE'; // the first attempt is still running
    if (!retryable || attempt >= maxAttempts) {
      throw new PaymentError(res.status, body);
    }
    const retryAfter = Number(res.headers.get('Retry-After'));
    await sleep(retryAfter > 0 ? retryAfter * 1000 : backoff);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
```

`crypto.randomUUID()` tersedia di browser dan Node.js. Di React Native, gunakan library UUID, seperti `randomUUID()` dari `expo-crypto`.

Berikut adalah response yang dapat diterima aplikasi, serta artinya untuk percobaan ulang:

| Response                                                      | Arti                                                                        | Coba ulang dengan key yang sama?                       |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| Tidak ada response (kesalahan jaringan, timeout)              | Kartu mungkin sudah atau belum ditagih                                      | Ya                                                     |
| 2xx                                                           | Selesai. Dengan `Idempotent-Replayed: true`, itu hasil percobaan pertama    | Tidak, tampilkan tanda terima                          |
| 409 dengan kode `IDEMPOTENCY_KEY_IN_USE`                      | Percobaan pertama masih berjalan                                            | Ya, setelah `Retry-After` detik                        |
| 5xx                                                           | Percobaan gagal, dan server melepaskan key                                  | Ya, dengan backoff                                     |
| 429                                                           | Terkena rate limit sebelum handler berjalan                                 | Ya, setelah `Retry-After` detik                        |
| 422 `IDEMPOTENCY_KEY_REUSED`                                  | Bug: key digunakan kembali untuk request yang berbeda                       | Tidak                                                  |
| 4xx lainnya: 400, 402 (ditolak), 404, 409 (sudah dibayar)     | Final. Setiap percobaan ulang dengan key ini mendapat jawaban yang sama     | Tidak. Tampilkan error; percobaan baru mendapat key baru |

Periksa `code`, bukan hanya statusnya. Status 409 juga bisa berarti pesanan sudah dibayar, dan itu bersifat final.

#### Simpan key di PostgreSQL

Penyimpanan in-memory tidak cukup untuk produksi. Catatannya hilang setiap kali proses berhenti, pada setiap deploy atau penggantian container, sehingga percobaan ulang yang tiba setelahnya akan menjalankan pembayaran lagi. Selain itu, setelah API berjalan di lebih dari satu instance, percobaan ulang yang masuk ke instance lain tidak akan menemukan catatannya, dan dua instance bisa sama-sama mengambil lock. Catatan-catatan tersebut memerlukan penyimpanan bersama yang dapat melakukan "buat jika belum ada" secara atomik.

`@nestjs/idempotency` tidak menyediakannya. Package ini mendefinisikan kontraknya, yaitu interface `IdempotencyStore`, dan Anda mengimplementasikannya di dalam provider aplikasi Anda menggunakan database atau klien Redis yang sudah dimiliki. Interface tersebut memiliki empat method. Masing-masing menerima key catatan dan owner terlebih dahulu, dan durasi diberikan dalam milidetik penuh:

- `acquire(key, owner, fingerprint, lockTtl)` membuat lock, atau mengembalikan catatan yang sudah ada: sedang berjalan, atau selesai beserta response-nya. Method ini harus atomik: dari berapa pun panggilan konkuren untuk key yang kosong, tepat satu yang boleh menang.
- `complete(key, owner, response, ttl)` mengubah lock menjadi catatan yang selesai, jika `owner` masih memegangnya.
- `release(key, owner)` menghapus lock, jika `owner` masih memegangnya, agar percobaan ulang dapat menjalankan handler lagi.
- `extend(key, owner, lockTtl)` mengatur ulang waktu kedaluwarsa lock ke `lockTtl` dari sekarang, jika `owner` masih memegangnya. Interceptor memanggilnya setiap `lockTtl / 3` selama handler berjalan dan hasilnya sedang disimpan.

`owner` adalah id acak untuk setiap percobaan, yang dikenal sebagai fencing token. Jika suatu percobaan berhenti memperbarui lock-nya (misalnya instance-nya crash) dan percobaan ulang mengambil alih setelah `lockTtl`, panggilan `extend()`, `complete()`, atau `release()` dari percobaan lama tidak melakukan apa-apa, alih-alih menimpa catatan percobaan ulang. Jadi "jika `owner` masih memegangnya" harus diperiksa dalam operasi atomik yang sama dengan penulisan: jika diperiksa pada pembacaan terpisah terlebih dahulu, pengambilalihan bisa menyelinap di antaranya.

Bagian ini menampilkan store tersebut dua kali: pertama dengan Drizzle, yang merupakan jalur tutorial, lalu di bawah "Dengan TypeORM" di akhir bagian ini, store yang sama untuk aplikasi yang ORM-nya adalah TypeORM. Pilih salah satu dari keduanya.

Store ini menyimpan datanya di PostgreSQL dengan Drizzle, sehingga catatan-catatan tersebut mendapatkan sebuah tabel di schema Drizzle-nya:

```typescript
@@filename(database/schema)
import type { IdempotencyStoredPayload } from '@nestjs/idempotency';
import { bigint, index, json, pgTable, text } from 'drizzle-orm/pg-core';

/** One row per idempotency record: an in-flight lock, or a completed response. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    // SHA-256 of the record key: keys can be longer than an index entry allows.
    keyHash: text('key_hash').primaryKey(),
    key: text('key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    // The attempt holding the lock; null once the record is completed.
    owner: text('owner'),
    // null while in flight. json, not jsonb: jsonb rejects "\u0000" in strings.
    response: json('response').$type<IdempotencyStoredPayload>(),
    // Epoch milliseconds.
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('idempotency_keys_expires_at_idx').on(table.expiresAt)],
);
```

Primary key-nya adalah hash SHA-256 dari key catatan, karena key catatan (sebuah scope, key klien, dan untuk GraphQL, path field) bisa lebih panjang dari yang diizinkan PostgreSQL dalam satu entri indeks. Response disimpan sebagai `json` alih-alih `jsonb`, karena `jsonb` menolak `\u0000` di dalam string, sedangkan body response dapat memuatnya. Buat migrasi dengan drizzle-kit, dan terapkan dengan `npx drizzle-kit migrate` seperti biasa:

```bash
$ npx drizzle-kit generate --name=idempotency
```

```sql
@@filename(drizzle/0000_idempotency.sql)
CREATE TABLE "idempotency_keys" (
	"key_hash" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"owner" text,
	"response" json,
	"expires_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys" USING btree ("expires_at");
```

Store ini mengimplementasikan setiap method dengan query builder Drizzle. Store menginjeksi database menggunakan `@InjectDrizzle()` dari `@nestjs/drizzle`, dan constructor mendaftarkan store ke `IdempotencyStorage`, sebuah registry yang diekspor oleh `IdempotencyModule`:

```typescript
@@filename(idempotency/drizzle-idempotency.store)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import { and, eq, gt, inArray, lte } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { createHash } from 'node:crypto';
import { idempotencyKeys } from '../database/schema.js';

export type Database = NodePgDatabase;

const { keyHash, owner: ownerColumn, expiresAt } = idempotencyKeys;

@Injectable()
export class DrizzleIdempotencyStore implements IdempotencyStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(
    key: string,
    owner: string,
    fingerprint: string,
    lockTtl: number,
  ): Promise<IdempotencyAcquireResult> {
    const hash = hashOf(key);
    // A second round only happens when the row was released or expired
    // between the two statements below.
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = Date.now();
      const lock = { fingerprint, owner, response: null, expiresAt: now + lockTtl };
      // Insert the lock, or take over an expired row. Of many concurrent
      // callers, PostgreSQL lets one write, and re-checks `setWhere` for the
      // others against the winner's row: they get no row back.
      const taken = await this.db
        .insert(idempotencyKeys)
        .values({ keyHash: hash, key, ...lock })
        .onConflictDoUpdate({
          target: keyHash,
          set: lock,
          setWhere: lte(expiresAt, now),
        })
        .returning({ keyHash });
      if (taken.length) {
        return { state: 'acquired' };
      }

      // Someone else holds the key: report their lock or record.
      const [row] = await this.db
        .select()
        .from(idempotencyKeys)
        .where(eq(keyHash, hash));
      if (row && row.expiresAt > now) {
        return row.response === null
          ? { state: 'in-flight', fingerprint: row.fingerprint }
          : { state: 'completed', fingerprint: row.fingerprint, response: row.response };
      }
    }
    throw new Error(`The idempotency record for "${key}" kept changing; try again`);
  }

  async complete(
    key: string,
    owner: string,
    response: IdempotencyStoredPayload,
    ttl: number,
  ): Promise<boolean> {
    const now = Date.now();
    const done = await this.db
      .update(idempotencyKeys)
      .set({ owner: null, response, expiresAt: now + ttl })
      .where(this.ownedBy(key, owner, now))
      .returning({ keyHash });
    return done.length === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const released = await this.db
      .delete(idempotencyKeys)
      .where(this.ownedBy(key, owner, Date.now()))
      .returning({ keyHash });
    return released.length === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const now = Date.now();
    const extended = await this.db
      .update(idempotencyKeys)
      .set({ expiresAt: now + lockTtl })
      .where(this.ownedBy(key, owner, now))
      .returning({ keyHash });
    return extended.length === 1;
  }

  /**
   * Deletes up to `limit` expired rows, for a scheduled job. Expired rows are
   * already ignored, and reused by the next request with the same key.
   */
  async prune(limit = 1000): Promise<number> {
    const now = Date.now();
    const expired = this.db
      .select({ keyHash })
      .from(idempotencyKeys)
      .where(lte(expiresAt, now))
      .limit(limit);
    const deleted = await this.db
      .delete(idempotencyKeys)
      // Checks the expiry again: a row taken over since the subquery read it stays.
      .where(and(inArray(keyHash, expired), lte(expiresAt, now)))
      .returning({ keyHash });
    return deleted.length;
  }

  /** The caller's lock, if it still holds it and it hasn't expired. */
  private ownedBy(key: string, owner: string, now: number) {
    return and(eq(keyHash, hashOf(key)), eq(ownerColumn, owner), gt(expiresAt, now));
  }
}

function hashOf(key: string) {
  return createHash('sha256').update(key).digest('hex');
}
```

Database diberi tipe `NodePgDatabase`, dan pengujian di bawah meng-cast database PGlite mereka ke tipe tersebut, karena store hanya menggunakan query builder yang sama-sama dimiliki kedua driver. Setiap method berupa satu pernyataan tunggal yang dijalankan PostgreSQL secara atomik, tanpa transaksi:

- `acquire()` menyisipkan lock, atau mengambil alih baris yang kedaluwarsa, dengan satu `INSERT ... ON CONFLICT DO UPDATE ... WHERE expires_at <= now`. Saat beberapa pemanggil berebut satu key, PostgreSQL mengizinkan salah satunya menulis dan memeriksa kembali `WHERE` untuk pemanggil lain terhadap baris pemenang, sehingga mereka tidak mendapatkan baris kembali dan justru membaca lock milik pemenang. Jika baris tersebut menghilang di antaranya (dilepas atau kedaluwarsa), `acquire()` akan mengulang kembali.
- `complete()`, `extend()`, dan `release()` memeriksa owner, serta memastikan lock belum kedaluwarsa, di dalam `WHERE` dari pernyataan yang menulis. Method-method ini menghitung baris yang dikembalikan oleh `returning()`, yang bekerja sama di setiap driver Drizzle.
- Baris yang kedaluwarsa langsung diabaikan, dan request berikutnya dengan key yang sama akan menggunakan kembali baris tersebut. Untuk menghapus sisanya, panggil `prune()` dari tugas terjadwal, misalnya dengan `@Interval()` dari `@nestjs/schedule`. Method ini memeriksa kembali waktu kedaluwarsa di dalam pernyataan `DELETE` itu sendiri, sehingga baris yang sempat diambil alih oleh percobaan ulang tetap dipertahankan.

Waktu kedaluwarsa berasal dari jam setiap instance (`Date.now()`), jadi pastikan jam tetap sinkron, seperti yang dilakukan NTP. Setiap request idempoten menambahkan satu atau dua pernyataan ke connection pool, ditambah satu `UPDATE` setiap `lockTtl / 3` selama handler-nya berjalan.

Store ini adalah provider biasa. Daftarkan database dengan `DrizzleModule` (lihat [Drizzle](/data/drizzle)), dan tambahkan store ke provider dari `AppModule`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { IdempotencyModule } from '@nestjs/idempotency';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DrizzleIdempotencyStore } from './idempotency/drizzle-idempotency.store.js';
import type { User } from './orders/order.js';
import { OrdersModule } from './orders/orders.module.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL! }),
    }),
    IdempotencyModule.forRoot({
      scope: (req: { user?: User }) => req.user?.id,
    }),
    OrdersModule,
  ],
  // Registers itself with IdempotencyStorage when Nest creates it.
  providers: [DrizzleIdempotencyStore],
})
export class AppModule {}
```

> info **Petunjuk** Aplikasi membaca `DATABASE_URL`, dan setelah tanda terima dienkripsi, `IDEMPOTENCY_KEYS`, dari `process.env`. Sebuah aplikasi memuat lingkungannya melalui `@nestjs/config`, dengan validation schema yang menghentikan proses startup saat ada variabel yang hilang, lalu menginjeksi `ConfigService` ke dalam factory-factory ini.

Saat startup, module mencatat store yang digunakannya, `IdempotencyStorage: DrizzleIdempotencyStore`, lalu berhenti menerima pendaftaran:

- Satu aplikasi memiliki satu store. Panggilan `registerSource()` kedua akan melempar error dengan menyebutkan nama kedua class.
- Lakukan pendaftaran dari constructor provider singleton. Registry dikunci saat `IdempotencyModule` diinisialisasi, sehingga store yang mendaftar belakangan (dari lifecycle hook, per request, atau di dalam module yang di-lazy-load) akan melempar error alih-alih diabaikan secara diam-diam.
- Tanpa store yang terdaftar, module menyimpan catatan di memori. Di produksi (`NODE_ENV=production`), module menolak untuk berjalan dengan cara tersebut, kecuali Anda menyetel `allowInMemoryStorage: true`, yang berarti menerima risiko bahwa setiap restart atau deploy akan menghapus catatan.

Setiap store diuji dengan contract suite yang sama, yang diekspor oleh `@nestjs/idempotency/testing` sebagai kasus uji biasa untuk test runner apa pun. Suite ini mencakup setiap method, pemeriksaan owner, kedaluwarsa, dan dengan `concurrent`, race condition yang gagal ditangani oleh store yang membaca lalu menulis. Proyek contoh menjalankannya terhadap store ini di PGlite, dan di PostgreSQL melalui pool `pg`, di mana 32 pemanggil berebut setiap key pada hingga 16 koneksi:

```typescript
@@filename(test/step-3.drizzle-store.spec)
import { PGlite } from '@electric-sql/pglite';
import { IdempotencyStorage } from '@nestjs/idempotency';
import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { DrizzleIdempotencyStore, type Database } from '../src/idempotency/drizzle-idempotency.store.js';

const migrationsFolder = new URL('../drizzle', import.meta.url).pathname;
// ...
describe('DrizzleIdempotencyStore on PGlite', () => {
  let pglite: PGlite;
  let store: DrizzleIdempotencyStore;

  beforeAll(async () => {
    pglite = new PGlite();
    const db = drizzlePglite({ client: pglite });
    await migratePglite(db, { migrationsFolder }); // npx drizzle-kit migrate
    store = new DrizzleIdempotencyStore(db as unknown as Database, new IdempotencyStorage());
  });
  afterAll(() => pglite.close());

  describe('the IdempotencyStore contract', () => {
    // The store reads Date.now(): fake Date alone, so the driver keeps its timers.
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());

    // One store and one table for every case: each case uses keys of its own.
    const cases = idempotencyStoreContract(() => store, {
      advanceTime: (ms) => vi.setSystemTime(Date.now() + ms),
      concurrent: true,
    });
    for (const c of cases) {
      it(c.name, c.run);
    }
  });
  // ...
});
```

**Dengan TypeORM.** Store yang sama untuk aplikasi yang ORM-nya adalah TypeORM, pada tabel yang sama. Drizzle tetap menjadi jalur tutorial: gunakan store ini sebagai pengganti store di atas, bukan berdampingan dengannya. Tabel berupa sebuah entity, dan setiap kolom menyatakan tipenya, sehingga TypeORM CLI, yang memuatnya tanpa metadata decorator, melihat schema yang sama seperti aplikasi:

```typescript
@@filename(typeorm/idempotency-key.entity)
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// The idempotency_keys table of the Drizzle schema in src/database/schema.ts, as an entity.
// Every column states its type, so the entity loads the same with or without emitted
// decorator metadata (the TypeORM CLI runs it through tsx, which emits none).

/** Reads a `bigint` column as a number: TypeORM returns it as a string. */
const epochMs = {
  to: (value: number) => value,
  from: (value: string) => Number(value),
};

/** One row per idempotency record: an in-flight lock, or a completed response. */
@Entity('idempotency_keys')
@Index('idempotency_keys_expires_at_idx', ['expiresAt'])
export class IdempotencyKeyEntity {
  // SHA-256 of the record key: keys can be longer than an index entry allows.
  @PrimaryColumn({ type: 'text', name: 'key_hash' })
  keyHash: string;

  @Column({ type: 'text' })
  key: string;

  @Column({ type: 'text' })
  fingerprint: string;

  // The attempt holding the lock; null once the record is completed.
  @Column({ type: 'text', nullable: true })
  owner: string | null;

  // null while in flight. json, not jsonb: jsonb rejects "\u0000" in strings. An
  // IdempotencyStoredPayload, typed `object`: its `unknown` body doesn't fit TypeORM's insert types.
  @Column({ type: 'json', nullable: true })
  response: object | null;

  // Epoch milliseconds.
  @Column({ type: 'bigint', name: 'expires_at', transformer: epochMs })
  expiresAt: number;
}
```

TypeORM mengembalikan kolom `bigint` sebagai string, sehingga sebuah transformer membaca kembali `expiresAt` sebagai angka. Kolom response diberi tipe `object` alih-alih `IdempotencyStoredPayload`, karena body bertipe `unknown` pada payload tidak cocok dengan tipe insert TypeORM; store meng-cast-nya saat membaca catatan. TypeORM CLI dan `TypeOrmModule` berbagi satu set opsi dalam sebuah berkas data source:

```typescript
@@filename(typeorm/data-source)
import { DataSource, type DataSourceOptions } from 'typeorm';
import { IdempotencyKeyEntity } from './idempotency-key.entity.js';
import { Idempotency1790321611502 } from './migrations/1790321611502-Idempotency.js';

/** What the application's TypeOrmModule and the TypeORM CLI share. */
export const dataSourceOptions = {
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [IdempotencyKeyEntity],
  migrations: [Idempotency1790321611502],
} satisfies DataSourceOptions;

// The TypeORM CLI's data source: `migration:generate` compares the entities with this database.
export default new DataSource(dataSourceOptions);
```

Buat migrasi dari entity, terapkan, lalu periksa bahwa entity dan database sudah sesuai. CLI memerlukan loader TypeScript untuk berkas data source; contoh ini menggunakan `tsx`:

```bash
$ npx tsx ./node_modules/typeorm/cli.js migration:generate src/typeorm/migrations/Idempotency -d src/typeorm/data-source.ts --pretty
Migration /store/src/typeorm/migrations/1790321611502-Idempotency.ts has been generated successfully.
$ npx tsx ./node_modules/typeorm/cli.js migration:run -d src/typeorm/data-source.ts
$ npx tsx ./node_modules/typeorm/cli.js migration:generate src/typeorm/migrations/Check -d src/typeorm/data-source.ts --check
No changes in database schema were found
```

Migrasi yang dibuatnya, `1790321611502-Idempotency.ts`, berisi pernyataan `CREATE TABLE` dan `CREATE INDEX` dari migrasi Drizzle, dan `migrations` di data source mencantumkannya. Sekarang buat store-nya dengan aturan yang sama seperti versi Drizzle:

```typescript
@@filename(typeorm/typeorm-idempotency.store)
import { Injectable } from '@nestjs/common';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import { createHash } from 'node:crypto';
import { DataSource, MoreThan } from 'typeorm';
import { IdempotencyKeyEntity } from './idempotency-key.entity.js';

/**
 * Keeps idempotency records in PostgreSQL, through TypeORM: the Drizzle
 * store, on the same table. Each method is a single statement, so the
 * guarantees hold with any number of API instances.
 */
@Injectable()
export class TypeOrmIdempotencyStore implements IdempotencyStore {
  constructor(
    private readonly dataSource: DataSource,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(
    key: string,
    owner: string,
    fingerprint: string,
    lockTtl: number,
  ): Promise<IdempotencyAcquireResult> {
    const hash = hashOf(key);
    // A second round only happens when the row was released or expired
    // between the two statements below.
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = Date.now();
      // Insert the lock, or take over an expired row. Of many concurrent
      // callers, PostgreSQL lets one write, and re-checks the overwrite
      // condition for the others against the winner's row: they get no row back.
      const { raw } = await this.dataSource
        .createQueryBuilder()
        .insert()
        .into(IdempotencyKeyEntity)
        .values({ keyHash: hash, key, fingerprint, owner, response: null, expiresAt: now + lockTtl })
        .orUpdate(['fingerprint', 'owner', 'response', 'expires_at'], ['key_hash'], {
          overwriteCondition: { where: 'idempotency_keys.expires_at <= :now', parameters: { now } },
        })
        .returning(['keyHash'])
        .updateEntity(false)
        .execute();
      if ((raw as unknown[]).length === 1) {
        return { state: 'acquired' };
      }

      // Someone else holds the key: report their lock or record.
      const row = await this.dataSource.manager.findOneBy(IdempotencyKeyEntity, { keyHash: hash });
      if (row && row.expiresAt > now) {
        return row.response === null
          ? { state: 'in-flight', fingerprint: row.fingerprint }
          : { state: 'completed', fingerprint: row.fingerprint, response: row.response as IdempotencyStoredPayload };
      }
    }
    throw new Error(`The idempotency record for "${key}" kept changing; try again`);
  }

  async complete(
    key: string,
    owner: string,
    response: IdempotencyStoredPayload,
    ttl: number,
  ): Promise<boolean> {
    const now = Date.now();
    const { affected } = await this.dataSource.manager.update(IdempotencyKeyEntity, ownedBy(key, owner, now), {
      owner: null,
      response,
      expiresAt: now + ttl,
    });
    return affected === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const { affected } = await this.dataSource.manager.delete(IdempotencyKeyEntity, ownedBy(key, owner, Date.now()));
    return affected === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const now = Date.now();
    const { affected } = await this.dataSource.manager.update(IdempotencyKeyEntity, ownedBy(key, owner, now), {
      expiresAt: now + lockTtl,
    });
    return affected === 1;
  }

  /**
   * Deletes up to `limit` expired rows, for a scheduled job. Expired rows are
   * already ignored, and reused by the next request with the same key.
   */
  async prune(limit = 1000): Promise<number> {
    const expired = this.dataSource.manager
      .createQueryBuilder(IdempotencyKeyEntity, 'expired')
      .select('expired.keyHash')
      .where('expired.expiresAt <= :now')
      .limit(limit);
    const { affected } = await this.dataSource
      .createQueryBuilder()
      .delete()
      .from(IdempotencyKeyEntity)
      .where(`key_hash IN (${expired.getQuery()})`)
      // Checks the expiry again: a row taken over since the subquery read it stays.
      .andWhere('expires_at <= :now', { now: Date.now() })
      .execute();
    return affected ?? 0;
  }
}

/** The caller's lock, if it still holds it and it hasn't expired. */
function ownedBy(key: string, owner: string, now: number) {
  return { keyHash: hashOf(key), owner, expiresAt: MoreThan(now) };
}

function hashOf(key: string) {
  return createHash('sha256').update(key).digest('hex');
}
```

- **`acquire()`** adalah `INSERT ... ON CONFLICT DO UPDATE ... WHERE expires_at <= now` yang sama, melalui insert query builder: `orUpdate()` mencantumkan kolom yang ditimpa saat pengambilalihan, opsi `overwriteCondition`-nya menjadi `WHERE`, dan `returning()` hanya mengembalikan baris kepada pemanggil yang menulis.
- **`complete()`, `extend()`, dan `release()`** adalah `update()` dan `delete()` pada entity manager, dengan owner dan `MoreThan(now)` di dalam kriterianya, serta membaca `affected`. Jangan pernah gunakan `save()`: method ini membaca baris terlebih dahulu, sehingga pengambilalihan bisa menyelinap di antaranya.
- **`prune()`** membangun subquery yang memilih baris kedaluwarsa menggunakan select query builder, dan menempatkan SQL-nya di dalam `WHERE` dari `DELETE`, di sebelah pemeriksaan kedaluwarsa.

Store menginjeksi `DataSource` yang disediakan oleh `TypeOrmModule`. Daftarkan module dengan opsi data source sebagai pengganti `DrizzleModule`, dan store sebagai pengganti `DrizzleIdempotencyStore`:

```typescript
@@filename(typeorm/app.module)
import { Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { User } from '../orders/order.js';
import { OrdersModule } from '../orders/orders.module.js';
import { dataSourceOptions } from './data-source.js';
import { TypeOrmIdempotencyStore } from './typeorm-idempotency.store.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      // The entity and migration the CLI uses; migrations run on deploy (`migration:run`).
      useFactory: () => ({ ...dataSourceOptions, url: process.env.DATABASE_URL }),
    }),
    IdempotencyModule.forRoot({
      scope: (req: { user?: User }) => req.user?.id,
    }),
    OrdersModule,
  ],
  // Registers itself with IdempotencyStorage when Nest creates it.
  providers: [TypeOrmIdempotencyStore],
})
export class AppModule {}
```

Contract suite dijalankan di atasnya tanpa perubahan. TypeORM terhubung melalui `pg`, sehingga suite ini memerlukan server PostgreSQL dan akan dilewati jika tidak tersedia. Satu kasus lagi memeriksa bahwa entity dan migrasi sudah sesuai, seperti yang diperiksa oleh `migration:generate --check`:

```typescript
@@filename(test/typeorm-idempotency.store.spec)
import { IdempotencyStorage } from '@nestjs/idempotency';
import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
import { DataSource } from 'typeorm';
import { startPostgres } from '../../../test-support/postgres.js';
import { dataSourceOptions } from '../src/typeorm/data-source.js';
import { TypeOrmIdempotencyStore } from '../src/typeorm/typeorm-idempotency.store.js';
// ...
const { postgres, reason } = await startPostgres();
afterAll(() => postgres?.stop());

describe.skipIf(!postgres)(`TypeOrmIdempotencyStore on PostgreSQL${postgres ? '' : ` (skipped: ${reason})`}`, () => {
  let dataSource: DataSource;
  let url: string;
  let store: TypeOrmIdempotencyStore;

  beforeAll(async () => {
    url = await postgres!.createDatabase('idempotency_typeorm_store');
    dataSource = await new DataSource({ ...dataSourceOptions, url, poolSize: 16 }).initialize();
    await dataSource.runMigrations(); // npx typeorm migration:run
    store = new TypeOrmIdempotencyStore(dataSource, new IdempotencyStorage());
  });
  afterAll(() => dataSource?.destroy());

  describe('the IdempotencyStore contract', () => {
    // The store reads Date.now(): fake Date alone, so the driver keeps its timers.
    beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => vi.useRealTimers());

    // One store and one table for every case: each case uses keys of its own.
    // 32 callers per race, on up to 16 connections.
    const cases = idempotencyStoreContract(() => store, {
      advanceTime: (ms) => vi.setSystemTime(Date.now() + ms),
      concurrent: { callers: 32 },
    });
    for (const c of cases) {
      it(c.name, c.run);
    }
  });

  it('has a migration that matches the entity (what `migration:generate --check` checks)', async () => {
    const { upQueries } = await dataSource.driver.createSchemaBuilder().log();
    expect(upQueries.map((query) => query.query)).toEqual([]);
  });
  // ...
});
```

`startPostgres()` adalah helper pengujian yang membuat database sementara di server PostgreSQL, atau melewati suite jika tidak tersedia. Contoh ini juga menjalankan dua instance `AppModule` TypeORM pada satu database, satu melakukan penagihan sementara yang lain menjawab 409.

> info **Petunjuk** Menggunakan Prisma? [Kontrak store](/reliability/idempotency#kontrak-store), setelah tutorial, menunjukkan cara Prisma mengekspresikan pernyataan-pernyataan ini. Periksa store Anda dengan suite yang sama.

#### Simpan key di Redis sebagai gantinya

Jika API Anda sudah menjalankan Redis, Anda dapat menyimpan record di sana alih-alih di PostgreSQL. Redis sangat cocok untuk penyimpanan ini: sebuah record berupa hash kecil yang kedaluwarsa secara otomatis di Redis, sehingga tidak memerlukan tugas pembersihan (*pruning job*), dan key yang sering diakses, seperti klien yang mencoba ulang satu pembayaran setiap detik, hanya memerlukan satu round trip ke memori alih-alih row lock di database utama. Konsekuensinya adalah adanya penyimpanan kedua yang harus dijalankan, dilindungi, dan dicadangkan, serta Redis harus dikonfigurasi agar tidak pernah menghapus record (lihat daftar periksa produksi).

Setiap method berupa satu skrip Lua, yang dijalankan Redis secara atomik:

```typescript
@@filename(idempotency/redis-idempotency.store)
import { Inject, Injectable } from '@nestjs/common';
import {
  IdempotencyStorage,
  type IdempotencyAcquireResult,
  type IdempotencyStore,
  type IdempotencyStoredPayload,
} from '@nestjs/idempotency';
import { REDIS } from '../redis/redis.module.js';

/** The one ioredis method this store needs. */
export interface RedisClient {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

// Creates the lock if no record exists. Otherwise returns the record, in the
// same round trip.
const ACQUIRE = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  redis.call('HSET', KEYS[1], 'state', 'in-flight', 'fp', ARGV[1], 'owner', ARGV[2])
  redis.call('PEXPIRE', KEYS[1], ARGV[3])
  return {1}
end
local r = redis.call('HMGET', KEYS[1], 'state', 'fp', 'resp')
return {0, r[1], r[2], r[3]}
`;

// Turns our lock into a completed record, unless another attempt took it over.
const COMPLETE = `
if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'state', 'completed', 'resp', ARGV[2])
redis.call('HDEL', KEYS[1], 'owner')
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1
`;

// Deletes the lock, but only if it is still ours.
const RELEASE = `
if redis.call('HGET', KEYS[1], 'owner') == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

// Renews our lock while the handler runs, but only if it is still ours.
const EXTEND = `
if redis.call('HGET', KEYS[1], 'owner') ~= ARGV[1] then return 0 end
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
`;

type AcquireReply =
  | [1]
  | [0, 'in-flight' | 'completed', string, string | null];

@Injectable()
export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(
    @Inject(REDIS) private readonly redis: RedisClient,
    storage: IdempotencyStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(
    key: string,
    owner: string,
    fingerprint: string,
    lockTtl: number,
  ): Promise<IdempotencyAcquireResult> {
    const reply = (await this.redis.eval(
      ACQUIRE, 1, this.key(key), fingerprint, owner, lockTtl,
    )) as AcquireReply;
    if (reply[0] === 1) {
      return { state: 'acquired' };
    }
    const [, state, storedFingerprint, response] = reply;
    return state === 'completed'
      ? { state, fingerprint: storedFingerprint, response: JSON.parse(response!) }
      : { state, fingerprint: storedFingerprint };
  }

  async complete(
    key: string,
    owner: string,
    response: IdempotencyStoredPayload,
    ttl: number,
  ): Promise<boolean> {
    const done = await this.redis.eval(
      COMPLETE, 1, this.key(key), owner, JSON.stringify(response), ttl,
    );
    return done === 1;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const released = await this.redis.eval(RELEASE, 1, this.key(key), owner);
    return released === 1;
  }

  async extend(key: string, owner: string, lockTtl: number): Promise<boolean> {
    const extended = await this.redis.eval(EXTEND, 1, this.key(key), owner, lockTtl);
    return extended === 1;
  }

  private key(key: string) {
    return `idem:${key}`;
  }
}
```

Setiap record berupa hash di `idem:<scope>:<key>`, dengan field `state`, `fp` (fingerprint), `owner`, dan `resp` (response yang disimpan dalam format JSON). Hash tersebut kedaluwarsa dengan sendirinya: `lockTtl` setelah pembaruan terakhir saat masih diproses, dan setelah `ttl` begitu selesai, sehingga tidak ada tugas pembersihan yang diperlukan. Setiap skrip hanya menyentuh satu key, sehingga penyimpanan ini juga dapat digunakan dengan Redis Cluster. Redis menjalankan skrip secara atomik, tetapi tidak membatalkan penulisan skrip jika perintah berikutnya gagal. Sebagai contoh, `PEXPIRE` menolak pecahan milidetik, dan jika gagal setelah `HSET`, itu akan meninggalkan lock yang tidak pernah kedaluwarsa. Itulah sebabnya interceptor menyerahkan nilai milidetik bulat ke store.

Nest menyuntikkan klien Redis, dan constructor mendaftarkan store, seperti pada store PostgreSQL. Sebuah aplikasi hanya memiliki satu store, sehingga `RedisIdempotencyStore` menggantikan store lainnya di `AppModule`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import { RedisIdempotencyStore } from './idempotency/redis-idempotency.store.js';
import type { User } from './orders/order.js';
import { OrdersModule } from './orders/orders.module.js';
import { RedisModule } from './redis/redis.module.js';

@Module({
  imports: [
    RedisModule,
    IdempotencyModule.forRoot({
      scope: (req: { user?: User }) => req.user?.id,
    }),
    OrdersModule,
  ],
  providers: [RedisIdempotencyStore],
})
export class AppModule {}
```

`RedisModule` mewakili module Redis aplikasi Anda: sebuah module global yang menyediakan klien ioredis di bawah token `REDIS`, misalnya dengan `useFactory: () => new Redis(process.env.REDIS_URL!)`, dan menutupnya dengan `quit()` di `onApplicationShutdown()`, setelah package menyelesaikan request yang sedang berjalan. `RedisClient` tidak meminta apa pun selain `eval()`, yang disediakan apa adanya oleh instance `Redis` ioredis. Saat startup, baris log berbunyi `IdempotencyStorage: RedisIdempotencyStore`, dan aturan registry dari store PostgreSQL tetap berlaku: satu store, didaftarkan dari constructor.

Proyek contoh juga menjalankan suite pengujian kontrak terhadap store ini:

```typescript
@@filename(test/step-4.redis-store.spec)
import { idempotencyStoreContract } from '@nestjs/idempotency/testing';
// ...
describe('RedisIdempotencyStore, the IdempotencyStore contract (on FakeRedis)', () => {
  let redis: FakeRedis;
  const cases = idempotencyStoreContract(
    () => {
      redis = new FakeRedis();
      return new RedisIdempotencyStore(redis, new IdempotencyStorage());
    },
    // Redis expires keys on its own clock: the fake's.
    { advanceTime: (ms) => redis.advance(ms), concurrent: true },
  );
  for (const c of cases) {
    it(c.name, c.run);
  }
});
```

> info **Petunjuk** Proyek contoh tutorial ini tidak memiliki server Redis, sehingga pengujiannya menjalankan store terhadap tiruan dalam proses yang mengimplementasikan keempat skrip yang sama dalam JavaScript. Itu mencakup logika store dan cara membaca balasannya, tetapi tidak skrip Lua itu sendiri. Jalankan suite pengujian kontrak terhadap Redis sungguhan, misalnya di dalam container, sebelum Anda mengandalkan store ini. Tanpa `advanceTime`, suite akan menunggu waktu kedaluwarsa yang sebenarnya, yang memakan waktu sekitar sepuluh detik.

Langkah-langkah selanjutnya menampilkan `DrizzleIdempotencyStore` di daftar module-nya. Dengan Redis, daftarkan `RedisIdempotencyStore` sebagai gantinya: enkripsi, layanan pengiriman, dan opsi penyesuaian bekerja dengan cara yang sama, dan saat enkripsi aktif, field `resp` menyimpan amplop tersegel alih-alih kolom `response`.

#### Enkripsi tanda terima yang disimpan

Response yang disimpan berisi seluruh tanda terima: id tanda terima dari penyedia pembayaran, jumlah pembayaran, dan empat digit terakhir kartu. Semuanya berada di `idempotency_keys` dalam teks biasa, di setiap cadangan dan setiap dump database, jadi enkripsi record tersebut saat disimpan (*at rest*).

Kunci enkripsi adalah rahasia (*secret*) yang harus dibaca aplikasi saat mulai berjalan, bukan saat `app.module.ts` diimpor, jadi beralihlah ke `forRootAsync()`. Store tetap seperti semula, yaitu provider dari `AppModule` yang mendaftarkan dirinya sendiri, dan factory mengembalikan opsinya:

```typescript
@@filename(app.module)
IdempotencyModule.forRootAsync({
  useFactory: () => ({
    scope: (req: { user?: User }) => req.user?.id,
    encryption: {
      // Newest first: seal with the first key, open with any of them.
      keys: process.env.IDEMPOTENCY_KEYS!.split(','),
    },
  }),
}),
```

Buat kunci dengan `openssl rand -base64 32`, lalu simpan di secret manager Anda sebagai `IDEMPOTENCY_KEYS`. Dengan enkripsi aktif, kolom `response` menyimpan amplop tersegel, `v1.<keyId>.<iv>.<ciphertext>.<tag>`, alih-alih tanda terima:

- Record dienkripsi dengan AES-256-GCM, dengan IV acak untuk setiap record.
- Fingerprint tetap dalam teks biasa. Store harus membandingkannya, dan nilainya toh berupa hash.
- Key record diautentikasi bersama dengan data, sehingga record yang disalin di bawah key pengguna lain gagal dibuka alih-alih diputar ulang di sana.
- Selama enkripsi aktif, record teks biasa ditolak, sehingga siapa pun yang memiliki akses tulis ke tabel tidak dapat menyisipkan response palsu.
- Kunci string harus minimal 32 karakter, dan diperluas dengan HKDF-SHA256. Itu cocok untuk rahasia acak seperti di atas, tetapi bukan hash kata sandi, jadi jangan gunakan kata sandi yang dipilih manusia. Kunci yang lebih pendek, atau yang memiliki spasi di sekitarnya (`IDEMPOTENCY_KEYS=new, old` terpecah menjadi kunci kedua yang diawali spasi), menghentikan aplikasi saat startup dengan error yang menyebutkan penyebabnya.

Aktifkan enkripsi sebelum endpoint menyimpan record pertamanya. Enkripsi mengubah format record di kedua arah: record teks biasa yang disimpan sebelum pengalihan, seperti halnya record tersegel setelah enkripsi dimatikan, gagal dibuka hingga kedaluwarsa, dan pemutaran ulangnya mendapatkan error 500 yang dijelaskan di bawah ini.

Untuk merotasi kunci tanpa merusak pemutaran ulang:

1. Buat kunci baru dan deploy `IDEMPOTENCY_KEYS=old-key,new-key`. Instance masih menyegel record dengan kunci lama, tetapi dapat membuka record yang disegel dengan kunci baru.
2. Setelah setiap instance menjalankan konfigurasi tersebut, deploy `IDEMPOTENCY_KEYS=new-key,old-key`. Record baru disegel dengan kunci baru, dan record lama tetap dapat dibuka. Selama rolling deploy, instance yang belum di-restart sudah dapat membuka record baru berkat langkah pertama.
3. Setelah `ttl` berlalu (48 jam, lihat [Sesuaikan TTL dan penanganan kegagalan](/reliability/idempotency#menyesuaikan-ttl-dan-penanganan-kegagalan)), setiap record yang disegel dengan kunci lama telah kedaluwarsa. Deploy `IDEMPOTENCY_KEYS=new-key`.

Jika Anda menghapus kunci terlalu cepat, pemutaran ulang record yang disegel dengannya akan **fail closed**. Klien mendapatkan error 500 `IDEMPOTENCY_RECORD_UNREADABLE`, kegagalan dicatat dalam log, dan handler tidak dijalankan lagi: record tersebut membuktikan bahwa kartu sudah ditagih, sehingga menjalankan handler dapat menagihnya dua kali. Error berhenti saat record kedaluwarsa.

#### Bayar melalui GraphQL

Situs web toko melakukan pembayaran melalui mutation GraphQL. Daftarkan `GraphQLModule` di `AppModule`:

```typescript
@@filename(app.module)
GraphQLModule.forRoot<ApolloDriverConfig>({
  driver: ApolloDriver,
  autoSchemaFile: true,
}),
```

Lalu tambahkan mutation ke resolver pesanan, di samping query-nya. Di GraphQL, key dapat berasal dari header `Idempotency-Key`, seperti pada REST, atau dari sebuah argumen. Argumen menempatkan key di dalam schema, tempat generator kode dan peninjau dapat melihatnya. Ini juga cocok untuk klien GraphQL, yang biasanya menetapkan header sekali per koneksi alih-alih per operasi. `@Idempotent()` membaca argumen `idempotencyKey` milik mutation jika ada, dan header jika tidak ada, sehingga resolver hanya perlu mendeklarasikan argumen tersebut:

```typescript
@@filename(orders/orders.resolver)
@Mutation(() => PaymentReceipt)
@Idempotent({ required: true })
payOrder(
  @Args('orderId', { type: () => ID }) orderId: string,
  @Args('input') input: PayOrderDto,
  @Args('idempotencyKey') _idempotencyKey: string,
  @CurrentUser() user: User,
) {
  return this.ordersService.pay(orderId, user, input);
}
```

`PayOrderDto` adalah class yang digunakan oleh endpoint REST, dengan tambahan `@InputType()` dan `@Field()`, dan `PaymentReceipt` adalah `@ObjectType()` dengan field tanda terima. Resolver menggunakan `AuthGuard` yang sama, yang membaca request dari konteks GraphQL. `scope` milik module menerima request yang sama, sehingga key di sini juga berlaku per pengguna. Argumennya berupa `String` non-null, sehingga validasi GraphQL sudah menolak operasi tanpa argumen tersebut:

```graphql
mutation PayOrder($orderId: ID!, $paymentMethod: String!, $key: String!) {
  payOrder(orderId: $orderId, input: { paymentMethod: $paymentMethod }, idempotencyKey: $key) {
    receiptId
    amount
    cardLast4
    paidAt
  }
}
```

Percobaan ulang dengan variabel yang sama mengembalikan hasil `payOrder` yang tersimpan, dengan tipe yang sama seperti yang dikembalikan resolver, sehingga field `Date` diputar ulang sebagai `Date`. Key record mendapatkan tambahan path field tersebut, seperti `usr_alice:<key>:payOrder`, karena satu operasi dapat berisi beberapa mutation. Setiap field disimpan dan diputar ulang secara terpisah, dan alias menjadi bagian dari path, sehingga percobaan ulang harus mengirimkan dokumen yang sama.

Penolakan berupa error pada field tersebut, bukan status HTTP. Response tetap berupa 200, karena field lain dalam operasi yang sama mungkin berhasil, dan status beserta penundaan percobaan ulang berada di `extensions` (`locations` dihilangkan):

```json
{
  "errors": [
    {
      "message": "A request with this idempotency key is still being processed.",
      "path": ["payOrder"],
      "extensions": {
        "code": "IDEMPOTENCY_KEY_IN_USE",
        "httpStatus": 409,
        "retryAfter": 2
      }
    }
  ],
  "data": null
}
```

Karena alasan yang sama, pemutaran ulang GraphQL tidak menetapkan header `Idempotent-Replayed`.

#### Deduplikasi event order.paid

Setelah pembayaran, `OrdersService` memancarkan event `order.paid`, dan layanan pengiriman mengatur kurir. Dalam praktiknya, event dikirim setidaknya sekali (*at least once*). Publisher yang mencoba ulang setelah timeout, atau broker (RabbitMQ, Kafka, NATS JetStream) yang mengirim ulang pesan yang belum di-acknowledge, dapat mengirimkan event yang sama dua kali, dan pelanggan akan menerima dua paket.

Deduplikasi event memerlukan id yang sama untuk setiap pengiriman event, sehingga diturunkan dari data alih-alih dibuat ulang di setiap pengiriman. Sebuah pesanan hanya dibayar sekali, sehingga `OrdersService` menggunakan `order-paid:` diikuti dengan id pesanan. Tandai [event handler](/microservices/basics#berbasis-event) dengan `@Idempotent()`, dan arahkan `keyFrom` ke id tersebut:

```typescript
@@filename(shipping/shipping.controller)
import { Controller } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import { Idempotent } from '@nestjs/idempotency';
import { ShipmentsService } from './shipments.service.js';

export interface OrderPaidEvent {
  eventId: string;
  orderId: string;
}

@Controller()
export class ShippingController {
  constructor(private readonly shipmentsService: ShipmentsService) {}

  @EventPattern('order.paid')
  @Idempotent({ required: true, keyFrom: { payload: 'eventId' } })
  async onOrderPaid(@Payload() event: OrderPaidEvent) {
    await this.shipmentsService.createFor(event.orderId);
  }
}
```

Secara default, handler microservice membaca key dari property `idempotencyKey` milik payload, lalu dari header transport yang ditentukan oleh opsi `header`. Di sini, `keyFrom` membaca `eventId` sebagai gantinya, dan `required: true` menolak event yang tidak memilikinya.

Layanan pengiriman adalah aplikasi terpisah, dengan database dan `IdempotencyModule` miliknya sendiri, serta mendaftarkan class store yang sama:

```typescript
@@filename(shipping/shipping.module)
import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { IdempotencyModule } from '@nestjs/idempotency';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DrizzleIdempotencyStore } from '../idempotency/drizzle-idempotency.store.js';
import { ShipmentsService } from './shipments.service.js';
import { ShippingController } from './shipping.controller.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      useFactory: () => ({ drizzle, connection: process.env.DATABASE_URL! }),
    }),
    IdempotencyModule.forRoot({
      ttl: '7d', // brokers can redeliver long after the first delivery
    }),
  ],
  controllers: [ShippingController],
  providers: [ShipmentsService, DrizzleIdempotencyStore],
})
export class ShippingModule {}
```

```typescript
@@filename(shipping/main)
import { NestFactory } from '@nestjs/core';
import { Transport, type MicroserviceOptions } from '@nestjs/microservices';
import { ShippingModule } from './shipping.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(ShippingModule, {
    transport: Transport.TCP,
    options: { host: '0.0.0.0', port: 4001 },
  });
  await app.listen();
}
bootstrap();
```

Beberapa detail berbeda dari API:

- Tidak ada `scope`, karena id event bersifat unik di seluruh sistem.
- `ttl` adalah 7 hari, karena pesan dapat kembali dari dead-letter queue jauh setelah pertama kali ditangani.
- Record dimiliki oleh handler: key record diakhiri dengan nama class dan method handler, seperti `order-paid%3Aord_1001:ShippingController.onOrderPaid`. Nest menjalankan setiap handler yang terdaftar untuk sebuah event, sehingga handler kedua untuk `order.paid`, misalnya yang mengirim nomor pelacakan lewat email, menyimpan record miliknya sendiri dan tetap menangani setiap event sekali.

Event duplikat ditangani dengan salah satu dari dua cara:

- Jika pengiriman pertama telah selesai, duplikat dilewati. Hasil yang tersimpan "diputar ulang", dan karena event tidak memiliki balasan, tidak ada yang terjadi.
- Jika pengiriman pertama masih berjalan, duplikat ditolak dengan `IDEMPOTENCY_KEY_IN_USE`, dan Nest mencatat error dalam log. Dengan transport yang melakukan acknowledge pesan, seperti RabbitMQ atau Kafka, jangan acknowledge pengiriman tersebut sebagai telah diproses. Biarkan transport mengirimkannya ulang nanti, saat event tersebut akan dilewati.

Bagaimanapun caranya, kurir hanya dipesan sekali. Percobaan ulang pembayaran HTTP tidak menghasilkan event duplikat sejak awal, karena request yang diputar ulang tidak pernah mencapai `OrdersService`.

#### Menyesuaikan TTL dan penanganan kegagalan

Nilai bawaannya adalah titik awal. Ini adalah konfigurasi akhir API tersebut:

```typescript
@@filename(app.module)
IdempotencyModule.forRootAsync({
  useFactory: () => ({
    scope: (req: { user?: User }) => req.user?.id,
    encryption: {
      // Newest first: seal with the first key, open with any of them.
      keys: process.env.IDEMPOTENCY_KEYS!.split(','),
    },
    // Longer than the app keeps retrying a queued payment (24 hours).
    ttl: '48h',
    // A crashed instance blocks a key for at most 45 seconds. While a
    // charge runs, its lock is renewed every 15 seconds.
    lockTtl: '45s',
    // How long a client waits after a 409 before it asks again.
    retryAfter: '2s',
  }),
}),
```

Setiap durasi menerima milidetik, atau string seperti `'45s'`, `'48h'` atau `'7d'`. Nilai yang tidak dapat di-parse akan menghentikan aplikasi saat startup, dengan error yang menyebutkan nama opsi tersebut.

- **`ttl`** (default: `'24h'`) adalah berapa lama hasil yang sudah selesai dapat diputar ulang. Nilainya harus lebih lama dari waktu terlama client terus mencoba ulang. Aplikasi mengantrekan pembayaran yang dilakukan secara offline hingga satu hari, jadi di sini nilainya 48 jam. Setelah `ttl`, key tersebut dilupakan, dan percobaan ulang akan menjalankan handler lagi. Di aplikasi ini, hal tersebut berakhir dengan error 409 "already paid" alih-alih penagihan kedua, tetapi pelanggan tidak mendapatkan tanda terima.
- **`lockTtl`** (default: `'60s'`) adalah berapa lama lock yang sedang berjalan bertahan setelah instance yang menjalankan handler mengalami crash. Saat handler berjalan, interceptor memperbarui lock setiap `lockTtl / 3`, di sini setiap 15 detik, sehingga penagihan yang memakan waktu lebih dari 45 detik tetap mempertahankannya, dan percobaan ulang mendapat 409. Setelah pembaruan berhenti, lock kedaluwarsa dan percobaan ulang mengambil alih key. `lockTtl` yang lebih pendek membebaskan key lebih cepat setelah crash, tetapi memperbarui lebih sering. Jika store tidak dapat dijangkau untuk memperbarui lock, interceptor mencatat peringatan bahwa lock telah hilang.
- **`maxLockHold`** (default: `'1h'`) adalah berapa lama handler yang sedang berjalan terus memperbarui lock-nya. Handler yang macet melewati batas ini akan berhenti diperbarui, sehingga lock-nya kedaluwarsa setelah `lockTtl` dan percobaan ulang dapat menjalankan handler untuk kedua kalinya. Jika handler akhirnya selesai, hasilnya disimpan hanya jika tidak ada percobaan ulang yang mengambil alih key tersebut.
- **`retryAfter`** (default: `'1s'`) adalah nilai header `Retry-After` pada respons 409, dalam detik bulat. Penagihan kartu biasanya memakan waktu satu atau dua detik, jadi API meminta client menunggu 2 detik alih-alih memeriksa kembali setelah satu detik.

`@Idempotent()` menerima `required`, `ttl`, `lockTtl`, `maxLockHold`, `retryAfter`, `keyFrom`, `scope`, `fingerprint` dan `storeIf`, yang menimpa opsi module untuk handler tersebut. `fingerprint` memilih apa yang harus diulang oleh percobaan ulang, misalnya body tanpa timestamp client; method dan URL selalu dihitung. Decorator ini juga berfungsi pada class controller atau resolver, di mana ia mencakup handler yang mengubah state: route GET dan query GraphQL dilewati kecuali memiliki `@Idempotent()` sendiri. `@Idempotent()` milik handler digabungkan dengan opsi class, sehingga `required: true` di tingkat class tetap berlaku untuk handler yang hanya mengatur `lockTtl`.

Fungsi `scope` dijalankan untuk setiap jenis handler, dan apa yang diterimanya bergantung pada handler tersebut: request untuk HTTP dan GraphQL, tetapi payload pesan untuk handler microservice. Di aplikasi yang melayani keduanya dari satu `IdempotencyModule`, berikan `scope` sebuah objek sebagai gantinya, dengan satu fungsi per konteks di bawah key `http`, `graphql` dan `rpc`. Setiap fungsi diberi tipe sesuai apa yang diteruskan oleh konteksnya, dan konteks tanpa fungsi tidak diberi scope.

Tidak setiap hasil disimpan. Secara default, apa pun di bawah 500 akan disimpan:

| Hasil                                                                       | Default                                                     | Alasan                                                     |
| --------------------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| 2xx                                                                         | Disimpan dan diputar ulang                                  | Pembayaran berhasil                                        |
| 4xx `HttpException` (validasi 400, ditolak 402, 404, 409 sudah dibayar)     | Disimpan, dan dilempar lagi pada setiap pemutaran ulang     | Bersifat deterministik: request yang sama mendapat jawaban yang sama |
| Error lain dengan `status` 4xx (`AuthorizationError`, 403)                  | Disimpan sebagai exception Nest untuk status tersebut, dan diputar ulang | Package-nya mengubahnya menjadi status tersebut |
| 5xx atau error tidak dikenal (provider pembayaran 503, database mati)       | Tidak disimpan. Key dilepaskan, sehingga percobaan ulang berjalan lagi | Sebagian besar kegagalan terjadi sebelum efek samping |
| `StreamableFile`, stream, `@Res()` tanpa `passthrough`                      | Tidak disimpan. Key dilepaskan, dan peringatan dicatat      | Tidak dapat diputar ulang                                  |

Error yang diputar ulang dibangun kembali sebagai `HttpException` biasa dengan status dan body yang disimpan, dan melewati exception filter Anda lagi. Filter yang memeriksa `instanceof` terhadap class exception kustom akan melihat class dasarnya saat pemutaran ulang.

Opsi `storeIf` mengubah aturan tersebut. Opsi ini menerima status dan, ketika handler melempar error, menerima error tersebut. Misalnya, `storeIf: () => true` menyimpan error 5xx juga, seperti yang dilakukan Stripe. Itu penting untuk satu celah yang ditinggalkan oleh perilaku default: 5xx yang terjadi **setelah** efek samping. Jika provider pembayaran menagih kartu dan kemudian `markPaid()` gagal, key dilepaskan, dan percobaan ulang akan menagih lagi. Ada tiga cara untuk menutup celah tersebut:

- Berikan provider pembayaran sebuah key yang diturunkan dari id pengguna dan idempotency key. Sebagian besar provider pembayaran menerima idempotency key mereka sendiri, sehingga provider juga menduplikasi penagihan tersebut. Idempotency key saja tidak cukup, karena dua pengguna dapat mengirimkan nilai yang sama.
- Simpan error 5xx untuk handler ini dengan `storeIf`, dan biarkan aplikasi memulai percobaan baru setelah 5xx. Untuk hanya menyimpan kegagalan yang mengikuti penagihan, lempar exception khusus di sana dan periksa: `storeIf: (status, error) => status < 500 || error instanceof ChargeCapturedError`.
- Tulis pembayaran dan event dalam satu transaksi, dengan [transactional outbox](/reliability/outbox#prasyarat).

#### Mencobanya

Jalankan service pengiriman, dan API dengan `DATABASE_URL` (migrasi sudah diterapkan), `IDEMPOTENCY_KEYS` dan sandbox provider pembayaran yang sudah dikonfigurasi. Sandbox membutuhkan waktu sekitar setengah detik untuk merespons. Output di bawah ini dipangkas ke header yang relevan.

Pembayaran tanpa key ditolak:

```bash
$ curl -i localhost:3000/orders/ord_1001/pay \
    -H 'Authorization: Bearer alice-token' \
    --json '{"paymentMethod":"pm_card_visa"}'
HTTP/1.1 400 Bad Request

{"statusCode":400,"error":"Bad Request","code":"IDEMPOTENCY_KEY_REQUIRED","message":"An idempotency key is required for this operation."}
```

Panggilan pertama dengan key menagih kartu:

```bash
$ KEY=$(uuidgen)
$ curl -i localhost:3000/orders/ord_1001/pay \
    -H 'Authorization: Bearer alice-token' \
    -H "Idempotency-Key: $KEY" \
    --json '{"paymentMethod":"pm_card_visa"}'
HTTP/1.1 201 Created
Content-Type: application/json; charset=utf-8

{"orderId":"ord_1001","receiptId":"ch_0001","amount":4098,"cardLast4":"4242","paidAt":"2026-09-22T11:09:25.813Z"}
```

Percobaan ulang dengan key yang sama mendapat tanda terima yang sama, hingga `paidAt`, dan provider pembayaran tidak dipanggil:

```bash
$ curl -i localhost:3000/orders/ord_1001/pay \
    -H 'Authorization: Bearer alice-token' \
    -H "Idempotency-Key: $KEY" \
    --json '{"paymentMethod":"pm_card_visa"}'
HTTP/1.1 201 Created
Idempotent-Replayed: true
Content-Type: application/json; charset=utf-8

{"orderId":"ord_1001","receiptId":"ch_0001","amount":4098,"cardLast4":"4242","paidAt":"2026-09-22T11:09:25.813Z"}
```

Key yang sama dengan kartu berbeda adalah bug pada client:

```bash
$ curl -i localhost:3000/orders/ord_1001/pay \
    -H 'Authorization: Bearer alice-token' \
    -H "Idempotency-Key: $KEY" \
    --json '{"paymentMethod":"pm_card_mastercard"}'
HTTP/1.1 422 Unprocessable Entity

{"statusCode":422,"error":"Unprocessable Entity","code":"IDEMPOTENCY_KEY_REUSED","message":"This idempotency key was already used for a different request."}
```

Terakhir, kirim dua request dengan key baru secara bersamaan, untuk pesanan lainnya. Salah satunya ditagih, dan yang lainnya mendapat 409 dengan `Retry-After: 2` saat provider pembayaran masih bekerja:

```bash
$ KEY=$(uuidgen)
$ for i in 1 2; do
  curl -s -o /dev/null -w '%{http_code} %header{retry-after}\n' \
    localhost:3000/orders/ord_1002/pay \
    -H 'Authorization: Bearer alice-token' \
    -H "Idempotency-Key: $KEY" \
    --json '{"paymentMethod":"pm_card_visa"}' &
done; wait
409 2
201
```

> info **Petunjuk** `--json` memerlukan curl 7.82 atau lebih baru, dan `%header` di `-w` memerlukan curl 7.84 atau lebih baru.

#### Pengujian

Dalam pengujian end-to-end, pertahankan konfigurasi asli aplikasi, tetapi timpa provider `DrizzleIdempotencyStore` dengan `InMemoryIdempotencyStore` biasa. Instance biasa tidak mendaftarkan dirinya sendiri, sehingga module kembali ke in-memory store-nya, dan karena Nest tidak pernah membuat `DrizzleIdempotencyStore`, tidak ada yang melakukan query ke database (pool node-postgres terhubung pada query pertama, sehingga `DrizzleModule` juga tidak membuka koneksi). Kunci enkripsi tetap berasal dari `IDEMPOTENCY_KEYS`, jadi atur di lingkungan pengujian, misalnya dengan `test.env` di `vitest.config.mts`.

Mock provider pembayaran dengan sedikit jeda, sehingga dua request yang dikirim bersama saling tumpang tindih:

```typescript
@@filename(test/pay-order.e2e-spec)
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { InMemoryIdempotencyStore } from '@nestjs/idempotency';
import { Test } from '@nestjs/testing';
import { setTimeout } from 'node:timers/promises';
import { EMPTY } from 'rxjs';
import request from 'supertest';
import type { MockInstance } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { DrizzleIdempotencyStore } from '../src/idempotency/drizzle-idempotency.store.js';
import { SHIPPING_SERVICE } from '../src/orders/orders.service.js';
import { PaymentProviderClient } from '../src/payments/payment-provider.client.js';

describe('POST /orders/:id/pay', () => {
  let app: INestApplication;
  let charge: MockInstance<PaymentProviderClient['charge']>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DrizzleIdempotencyStore)
      .useValue(new InMemoryIdempotencyStore())
      .overrideProvider(SHIPPING_SERVICE)
      .useValue({ emit: () => EMPTY })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.listen(0, '127.0.0.1');

    charge = vi.spyOn(app.get(PaymentProviderClient), 'charge').mockImplementation(async (input) => {
      await setTimeout(100); // slow enough for duplicates to overlap
      return {
        id: 'ch_test',
        amount: input.amount,
        cardLast4: '4242',
        reference: input.reference,
        createdAt: new Date().toISOString(),
      };
    });
  });

  afterEach(() => app.close());

  const pay = (key: string) =>
    request(app.getHttpServer())
      .post('/orders/ord_1001/pay')
      .set('Authorization', 'Bearer alice-token')
      .set('Idempotency-Key', key)
      .send({ paymentMethod: 'pm_card_visa' });

  it('charges once when the app retries', async () => {
    const first = await pay('key-1').expect(201);
    const retry = await pay('key-1').expect(201).expect('Idempotent-Replayed', 'true');

    expect(retry.body).toEqual(first.body);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('rejects a duplicate that arrives while the first is in flight', async () => {
    const [a, b] = await Promise.all([pay('key-2'), pay('key-2')]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(charge).toHaveBeenCalledTimes(1);
  });
});
```

Setelah aplikasi diinisialisasi, `app.get(IdempotencyStorage).source` mengembalikan store yang sedang digunakan, di sini store in-memory. Method `peek(key)`-nya mengembalikan catatan mentah di bawah record key seperti `usr_alice:key-1` (`state`, `fingerprint` dan `response`), untuk assertion seperti "pembayaran yang ditolak telah disimpan". Uji store Anda sendiri secara terpisah, dengan contract suite dari [Menyimpan key di PostgreSQL](/reliability/idempotency#simpan-key-di-postgresql), terhadap server sungguhan. Untuk tetap menggunakan Drizzle store dalam pengujian end-to-end sebagai gantinya, ganti database yang didaftarkan `DrizzleModule`, dengan `overrideProvider(getDrizzleToken()).useValue(db)` (`getDrizzleToken` berasal dari `@nestjs/drizzle`), di mana `db` adalah database Drizzle di PGlite yang telah dimigrasi dengan migrasi Anda. Proyek contoh menguji enkripsi, GraphQL, event, dan penyesuaian dengan cara tersebut.

Lihat [Pengujian end-to-end](/fundamentals/testing#end-to-end-testing) untuk informasi lebih lanjut mengenai penyiapan pengujian.

#### Daftar periksa produksi

- Daftarkan store bersama (database Anda, atau Redis), bahkan untuk satu instance: catatan in-memory hilang pada setiap restart atau deploy, dan percobaan ulang setelahnya menjalankan handler lagi. Jalankan contract suite terhadapnya dengan `concurrent` aktif. Di produksi, aplikasi menolak untuk dijalankan tanpa store tersebut, kecuali `allowInMemoryStorage` diatur. Dengan Redis, konfigurasikan `maxmemory-policy noeviction`. Catatan yang dikeluarkan lebih awal adalah potensi penagihan ganda, dan karena setiap catatan idempotency memiliki TTL, kebijakan `volatile-*` juga akan mengeluarkannya.
- Atur `required: true` pada setiap endpoint yang memindahkan uang atau membuat sesuatu yang akan terlihat dua kali oleh pelanggan.
- Atur `scope` untuk setiap endpoint yang menghadap ke client. Tanpanya, key satu pengguna dapat memutar ulang response pengguna lain. Module mencatat peringatan ketika pengguna yang sudah masuk memanggil handler yang tidak memilikinya.
- Jaga agar idempotency interceptor tetap berada di luar global interceptor Anda yang lain. Global interceptor berjalan sesuai urutan pendaftarannya, dan provider `APP_INTERCEPTOR` milik `AppModule` terdaftar sebelum provider dari module yang diimpornya, sehingga mereka berjalan di luarnya dan melihat setiap pemutaran ulang. Module memberikan peringatan tentang hal tersebut saat startup. Module menolak untuk dijalankan ketika salah satunya adalah `ClassSerializerInterceptor`, karena pemutaran ulang akan memberikannya objek biasa dan mengirimkan field yang disembunyikan oleh `@Exclude()`. Daftarkan interceptor semacam itu dengan `app.useGlobalInterceptors()` di `main.ts`, atau di module yang diimpor setelah `IdempotencyModule`.
- Dengan database store, buat tabelnya melalui migrasi Anda, sesuaikan ukuran connection pool untuk statement-nya, jaga agar jam instance tetap sinkron, dan panggil `prune()` secara terjadwal.
- Pertahankan `ttl` di atas jendela percobaan ulang client. `lockTtl` hanya perlu mencakup crash, karena lock diperbarui saat handler berjalan.
- Pantau event-event tersebut. `IdempotencyEvents` bersifat injectable, dan stream `events$`-nya melaporkan setiap pemutaran ulang, setiap penolakan beserta `code`-nya, dan setiap lock yang hilang. Event yang sama dipublikasikan pada channel diagnostik `nestjs:idempotency:replayed`, `nestjs:idempotency:rejected` dan `nestjs:idempotency:lock-lost` untuk alat tracing. Pasang peringatan pada `lock-lost`: artinya hasil percobaan tidak ada di store, karena pembaruan gagal (store tidak dapat dijangkau, atau event loop diblokir lebih lama dari `lockTtl`) atau karena store gagal saat hasil ditulis, dan percobaan ulang mungkin menjalankan handler lagi.
- Aktifkan `encryption` ketika response berisi data pribadi atau pembayaran, sebelum endpoint menyimpan catatan pertamanya. Simpan key di secret manager, rotasi dalam tiga langkah di atas, dan jangan pernah menghapus key sebelum `ttl` berlalu.
- Berikan provider pembayaran sebuah key yang diturunkan dari id pengguna dan idempotency key, untuk mengantisipasi kegagalan setelah penagihan.
- Ketika beberapa service berbagi satu Redis, berikan masing-masing prefix key sendiri (`idem:` di dalam store) atau database sendiri. Record key hanya unik di dalam satu service: dua service dapat masing-masing memiliki class handler dengan nama yang sama, dan client dapat mengirimkan satu key ke keduanya.
- Pertahankan pemeriksaan state di dalam service, idealnya sebagai pembaruan database bersyarat. Idempotency key menduplikasi percobaan ulang dari satu percobaan, tetapi dua ketukan yang membuat dua key adalah dua percobaan.
- Izinkan browser mengirim header tersebut. Untuk client lintas-asal (cross-origin), tambahkan `Idempotency-Key` ke `allowedHeaders` CORS, serta `Idempotent-Replayed` dan `Retry-After` ke `exposedHeaders`.
- Jaga agar response idempotent tetap kecil. Seluruh body response disimpan, dan package ini belum memiliki batasan ukuran.

#### Kontrak store

Tutorial sebelumnya menulis store dengan Drizzle, dengan TypeORM, dan untuk Redis. Bagian ini merangkum apa yang harus dilakukan oleh setiap `IdempotencyStore`, untuk menulisnya dengan ORM lain. Bagian "Implementing a store" pada README package menjelaskan setiap method secara detail.

**Pendaftaran.** Store adalah singleton provider biasa yang memanggil `registerSource(this)` pada `IdempotencyStorage` yang dapat diinjeksi di dalam constructor-nya. Registry langsung memeriksa bentuknya, menolak pendaftaran kedua kecuali menyertakan `replace: true`, dan mengunci saat `IdempotencyModule` diinisialisasi sambil mencatat store yang digunakan. Jika tidak ada yang terdaftar, module akan menggunakan `InMemoryIdempotencyStore`, yang tidak dapat dibagikan antara satu instance dengan instance lain, dan kehilangan catatannya saat restart. Dengan `NODE_ENV=production`, proses startup justru akan gagal, kecuali Anda mengatur `allowInMemoryStorage: true`, yang berarti menerima hilangnya catatan pada setiap restart atau deploy.

**Method.** Keempatnya bersifat atomik: masing-masing menentukan siapa yang memegang sebuah key, dan pembacaan yang diikuti penulisan terpisah memungkinkan dua request sama-sama menjalankan handler, yang merupakan penagihan ganda yang ingin dicegah oleh package ini. Tidak ada yang menerima transaksi Anda: catatan idempotency ditulis secara tersendiri, tidak pernah sebagai bagian dari transaksi bisnis Anda.

| Method | Fungsinya | Cara menjaga sifat atomik |
| --- | --- | --- |
| `acquire(key, owner, fingerprint, lockTtl)` | Mengambil lock pada key yang kosong atau kedaluwarsa, atau mengembalikan catatan yang ditemukan | Satu insert yang mengambil alih baris yang kedaluwarsa dalam pernyataan yang sama, sehingga dari banyak pemanggil bersamaan tepat satu yang menang; yang lainnya membaca catatan pemenang |
| `complete(key, owner, response, ttl)` | Mengubah lock aktif milik pemilik menjadi catatan yang selesai | Compare-and-set: pemeriksaan pemilik dan kedaluwarsa berada di dalam `WHERE` pada pernyataan yang menulis |
| `release(key, owner)` | Menghapus lock aktif milik pemilik, sehingga percobaan ulang dapat menjalankan handler | Compare-and-set, seperti `complete()` |
| `extend(key, owner, lockTtl)` | Memperbarui lock aktif milik pemilik | Compare-and-set, seperti `complete()` |

**Dengan Prisma.** Store Drizzle dan TypeORM menjadi acuan, dengan tabel yang sama:

- **`acquire()`** adalah satu `INSERT ... ON CONFLICT (key_hash) DO UPDATE ... WHERE expires_at <= now RETURNING`. `upsert()` milik Prisma tidak memiliki kondisi pada update, jadi gunakan `$queryRaw`. Ketika tidak ada baris yang dikembalikan, baca catatannya seperti yang dilakukan store lainnya.
- **`complete()`, `release()`, dan `extend()`** meletakkan pemilik dan waktu kedaluwarsa di dalam `WHERE` dan menghitung barisnya: `updateMany()` atau `deleteMany()` dengan `keyHash`, `owner`, dan filter `gt: now` pada `expiresAt` di `where`, lalu `count === 1`. Jangan gunakan `update()` setelah `findUnique()`: cara itu membaca terlebih dahulu.
- **Kolom response** bertipe `json` alih-alih `jsonb`, di ORM mana pun: `jsonb` menolak `\u0000` di dalam string, sedangkan body response dapat mengandungnya.

**Uji** dengan suite dari `@nestjs/idempotency/testing`, seperti yang dilakukan store Drizzle, TypeORM, dan Redis. `idempotencyStoreContract()` mengembalikan kasus uji untuk test runner mana pun. `concurrent: true` melombakan 16 pemanggil untuk setiap key; jalankan terhadap PostgreSQL dengan connection pool, tempat panggilan-panggilan tersebut benar-benar saling tumpang tindih. `advanceTime` menggeser jam store untuk kasus kedaluwarsa, dan tanpanya kasus-kasus tersebut menunggu secara real time.

#### Referensi

##### Opsi module

`IdempotencyModule.forRoot()` menerima opsi berikut. `forRootAsync()` menerima `isGlobal` dan `imports` di tingkat atas, di samping `useFactory`, `useClass`, atau `useExisting`, dan factory mengembalikan sisanya. Setiap opsi kecuali `header`, `replayHeaders`, `storeTimeout`, `encryption`, `allowInMemoryStorage`, dan `isGlobal` juga dapat diatur per class atau handler di dalam `@Idempotent()`, tempat opsi tersebut digabungkan field demi field di atas opsi module.

| Opsi | Tipe | Default | Deskripsi |
| --- | --- | --- | --- |
| `required` | `boolean` | `false` | Menolak panggilan tanpa key dengan `IDEMPOTENCY_KEY_REQUIRED`. Lihat [Buat endpoint pembayaran menjadi idempotent](/reliability/idempotency#jadikan-endpoint-pembayaran-idempoten). |
| `scope` | fungsi, objek, atau `false` | tidak ada | Namespace key, seperti id pengguna. Sebuah objek memiliki satu fungsi per konteks, di bawah `http`, `graphql`, dan `rpc`. `false` secara sengaja berbagi satu namespace. |
| `ttl` | `Duration` | `'24h'` | Berapa lama hasil yang selesai diputar ulang. Lihat [Sesuaikan TTL dan penanganan kegagalan](/reliability/idempotency#menyesuaikan-ttl-dan-penanganan-kegagalan). |
| `lockTtl` | `Duration` | `'60s'` | Berapa lama lock yang sedang berjalan bertahan setelah pembaruan berhenti. Lock diperbarui setiap `lockTtl / 3`. |
| `maxLockHold` | `Duration` | `'1h'` | Berapa lama handler yang sedang berjalan terus memperbarui lock-nya. Lihat [Sesuaikan TTL dan penanganan kegagalan](/reliability/idempotency#menyesuaikan-ttl-dan-penanganan-kegagalan). |
| `retryAfter` | `Duration` | `'1s'` | Waktu tunggu yang dikirim bersama `IDEMPOTENCY_KEY_IN_USE`, dalam detik penuh, dibulatkan ke atas. |
| `keyFrom` | sumber, atau satu sumber per konteks | lihat di bawah | Asal key: `header`, `arg` (GraphQL), `payload` (microservices), atau sebuah fungsi dari `ExecutionContext`. |
| `fingerprint` | `(payload, context) => unknown` | seluruh payload | Apa yang harus diulangi oleh percobaan ulang. Method dan URL, field GraphQL atau pola pesan, dan scope selalu diperhitungkan. |
| `storeIf` | `(status, error) => boolean` | `status < 500` | Hasil mana yang disimpan dan diputar ulang. Lainnya melepaskan key. |
| `header` | `string` | `'Idempotency-Key'` | Header HTTP, yang juga dibaca oleh GraphQL, dan nama transport header untuk microservices. |
| `replayHeaders` | `string[]` | tidak ada | Header response yang diputar ulang selain `Location`, `Content-Type`, `Content-Language`, `Content-Location`, `ETag`, dan `Last-Modified`. `Set-Cookie` dan header yang ditulis platform untuk setiap response ditolak saat startup. |
| `storeTimeout` | `Duration` | `'10s'` | Berapa lama setiap panggilan store (`acquire()`, `complete()`, `release()`, dan `extend()`) boleh berlangsung. Lihat [Error](/reliability/idempotency#error). |
| `encryption` | objek dengan `keys` | mati | Enkripsi AES-256-GCM pada catatan yang disimpan. `keys` mencantumkan `Buffer` 32-byte atau string minimal 32 karakter, yang terbaru terlebih dahulu. Lihat [Enkripsi tanda terima yang disimpan](/reliability/idempotency#enkripsi-tanda-terima-yang-disimpan). |
| `allowInMemoryStorage` | `boolean` | `false` | Memungkinkan aplikasi produksi dijalankan tanpa store yang terdaftar. |
| `isGlobal` | `boolean` | `true` | Mendaftarkan module secara global. |

Setiap durasi menerima milidetik atau string seperti `'45s'`, `'48h'`, atau `'7d'`.

Secara default, key berasal dari sumber berikut:

| Konteks | Sumber default |
| --- | --- |
| HTTP | Header `Idempotency-Key` (opsi `header`) |
| GraphQL | Argumen `idempotencyKey` pada mutation, lalu header |
| Microservices | Property `idempotencyKey` pada payload, lalu transport header yang dinamai oleh `header` |

Sebuah key terdiri dari 1 hingga 255 karakter ASCII yang dapat dicetak. Angka di dalam payload dihitung sebagai digitnya.

##### Event

`IdempotencyEvents.events$` memancarkan setiap event, dan masing-masing juga dipublikasikan pada channel diagnostik. Setiap payload memiliki `type`, `context` (`'http'`, `'graphql'`, atau `'rpc'`), `handler` (seperti `OrdersController.pay`), `key`, dan, jika ada, `scope`.

| Tipe | Channel | Tipe payload | Field lainnya | Kapan |
| --- | --- | --- | --- | --- |
| `replayed` | `nestjs:idempotency:replayed` | `IdempotencyReplayedEvent` | `status` | Percobaan ulang mendapatkan hasil tersimpan, atau event duplikat dilewati |
| `rejected` | `nestjs:idempotency:rejected` | `IdempotencyRejectedEvent` | `code`, `status` | Panggilan ditolak sebelum handler-nya berjalan. Tidak ada `key` untuk `IDEMPOTENCY_KEY_REQUIRED` dan `IDEMPOTENCY_KEY_INVALID`. |
| `lock-lost` | `nestjs:idempotency:lock-lost` | `IdempotencyLockLostEvent` | `phase` (`'extend'`, `'complete'`, atau `'release'`) | Hasil percobaan tidak berada di dalam store, sehingga percobaan ulang dapat menjalankan handler lagi |

`IdempotencyEvent` adalah union dari ketiga tipe payload tersebut.

##### Error

Penolakan membawa salah satu kode berikut, yang bertipe `IdempotencyErrorCode`. Melalui HTTP, kode tersebut berada di dalam body response. Di GraphQL, kode berada di dalam `extensions` pada error field, dengan `httpStatus` dan, untuk 409, `retryAfter`. Pada microservices, payload `RpcException` memiliki `status`, `code`, `statusCode`, `message`, dan, untuk 409, `retryAfter`.

| Kode | Status | Pesan | Penyebab |
| --- | --- | --- | --- |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | An idempotency key is required for this operation. | Tidak ada key, dengan `required: true` |
| `IDEMPOTENCY_KEY_INVALID` | 400 | The idempotency key must be 1 to 255 printable ASCII characters. | Key terlalu panjang, memiliki karakter lain, atau bukan string maupun angka |
| `IDEMPOTENCY_KEY_IN_USE` | 409, dengan `Retry-After` | A request with this idempotency key is still being processed. | Panggilan pertama dengan key tersebut masih berjalan |
| `IDEMPOTENCY_KEY_REUSED` | 422 | This idempotency key was already used for a different request. | Key yang sama dengan fingerprint yang berbeda |
| `IDEMPOTENCY_RECORD_UNREADABLE` | 500 | The stored result for this idempotency key could not be read. | Catatan yang disimpan gagal didekripsi, misalnya karena key-nya telah dihapus |

Panggilan store yang memakan waktu lebih lama daripada `storeTimeout` akan gagal. `acquire()` yang kehabisan waktu menggagalkan request dengan `IdempotencyStoreTimeoutError`, yang diekspor dari `@nestjs/idempotency`. `complete()` atau `release()` yang kehabisan waktu dilaporkan sebagai lock yang hilang, dan hasilnya tetap dikirim ke pemanggil.
