### Supabase

Supabase memberi aplikasi sebuah database Postgres, sistem masuk (sign-in), penyimpanan berkas, dan API yang dapat dipanggil langsung oleh browser, yang sudah mencakup banyak kebutuhan tanpa backend. Yang tidak tercakup adalah pekerjaan yang membutuhkan rahasia (secret), percobaan ulang (retry), atau jadwal waktu (clock): webhook Stripe, tugas terjadwal, antrean, serta API admin. Nest mengambil alih pekerjaan tersebut di samping Supabase, pada database yang sama dan untuk pengguna yang sama.

| Tetap di Supabase | Masuk ke Nest |
| --- | --- |
| Pendaftaran, sign-in, dan reset kata sandi | Memeriksa siapa yang memanggil, dan apa yang boleh mereka lakukan |
| Postgres, migrasi, dan row level security | Aturan bisnis, dan query yang mencakup banyak tabel |
| Pembacaan dan penulisan dari browser yang dicakup oleh row level security | Segala hal yang membutuhkan secret: pembayaran, email, API lain |
| Storage dan Realtime | Webhook Stripe, tugas terjadwal, antrean, dan API admin |

Browser tetap memanggil Supabase secara langsung untuk hal-hal yang dicakup oleh row level security, dan memanggil Nest dengan access token yang sama untuk sisanya.

Jika yang Anda butuhkan hanya satu atau dua fungsi singkat, [Edge Functions](https://supabase.com/docs/guides/functions) mungkin sudah cukup, tanpa perlu menjalankan server. Layanan tersebut memiliki [batas waktu CPU dan durasi](https://supabase.com/docs/guides/functions/limits) serta tidak menyediakan tempat untuk menjalankan worker antrean, sehingga Nest lebih cocok begitu Anda memiliki pekerjaan terjadwal, antrean, atau banyak route yang berbagi kode.

Resep ini membangun aplikasi semacam itu di atas stack Supabase lokal, sehingga Anda dapat menjalankan setiap langkah sambil membaca. [Module yang sudah selesai](/recipes/supabase#module-yang-sudah-selesai) menunjukkan bagaimana seluruh bagian dihubungkan bersama.

#### Buat proyek

Stack lokal membutuhkan Docker.

```bash
$ npx @nestjs/cli new my-api
$ cd my-api
$ npx supabase init
$ npx supabase start
```

`npx supabase status -o env` mencetak URL dan kunci milik stack. Masukkan `API_URL`, `PUBLISHABLE_KEY`, `SECRET_KEY`, dan `DB_URL` ke dalam `.env`, dengan nama-nama yang dibaca oleh resep ini:

```bash
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

> warning **Peringatan** Secret key melewati row level security. Kunci ini hanya boleh berada di server, dan tidak pernah boleh ada di apa pun yang Anda kirimkan ke browser atau aplikasi mobile.

> info **Petunjuk** Proyek yang di-host memiliki kunci yang sama di dasbornya. Supabase sedang [menghentikan dukungan](https://supabase.com/docs/guides/api/api-keys) untuk kunci lama `anon` dan `service_role` pada akhir 2026, jadi gunakan kedua kunci ini.

Muat `.env` dengan [`@nestjs/config`](/application/configuration):

```bash
$ npm i --save @nestjs/config
```

```typescript
@Module({
  imports: [ConfigModule.forRoot()],
})
export class AppModule {}
```

Letakkan paling awal di dalam `imports`, karena module yang Anda tambahkan setelahnya membaca `process.env` saat dideklarasikan. Module yang dideklarasikan di berkas lain membacanya lebih awal, yaitu saat berkas tersebut diimpor, jadi gunakan `forRootAsync()` untuk apa yang Anda daftarkan di sana.

#### Definisikan tabel

Schema tetap berada di dalam migrasi Supabase:

```bash
$ npx supabase migration new notes
```

Tulis tabel di dalam berkas yang dibuat di bawah `supabase/migrations`, dengan kebijakan (policy) yang hanya mengizinkan pengguna mengakses baris miliknya sendiri. `auth.uid()` adalah pengguna pemilik access token pada request tersebut:

```sql
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null
);

alter table public.notes enable row level security;

create policy "Users manage their own notes" on public.notes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
```

Terapkan ke database lokal:

```bash
$ npx supabase db reset
```

> warning **Peringatan** API Supabase menyajikan tabel-tabel di dalam schema `public` kepada siapa saja yang memiliki publishable key, dan kunci tersebut berada di kode browser Anda. Aktifkan row level security pada setiap tabel yang Anda buat di sana, termasuk tabel yang hanya digunakan oleh Nest. Jika diaktifkan tanpa kebijakan apa pun, kunci tersebut tidak dapat membaca apa pun.

#### Verifikasi token Supabase

Supabase Auth menandatangani access token untuk setiap pengguna yang telah masuk, dan mempublikasikan kunci publik untuk memverifikasinya. [`@nestjs/authentication`](/security/authentication) dapat memverifikasi token dari issuer lain, sehingga Nest tidak memerlukan secret apa pun dari Supabase untuk mengetahui siapa yang memanggil:

```bash
$ npm i --save @nestjs/authentication
```

```typescript
@@filename(supabase/supabase-auth)
import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';

export interface SupabaseUser {
  id: string;
  email?: string;
  role?: string;
}

@Injectable()
export class SupabaseAuth extends JwtBearerProvider<SupabaseUser> {
  constructor(registry: AuthenticationRegistry) {
    super({
      jwks: `${process.env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`,
      issuer: `${process.env.SUPABASE_URL}/auth/v1`,
      audience: 'authenticated',
    });
    registry.registerProvider(this);
  }

  validate(claims: JwtClaims) {
    if (!claims.sub) {
      return null;
    }
    const { email, app_metadata } = claims as JwtClaims & {
      email?: string;
      app_metadata?: { role?: string };
    };
    return { id: claims.sub, email, role: app_metadata?.role };
  }
}
```

Peran (role) berasal dari `app_metadata`, yang hanya dapat diubah oleh server Anda. Pengguna yang sudah masuk dapat mengubah `user_metadata` miliknya sendiri menggunakan `supabase.auth.updateUser()`, jadi jangan pernah mendasarkan keputusan pada field tersebut.

Daftarkan module dan provider:

```typescript
@Module({
  imports: [AuthenticationModule.forRoot({})],
  providers: [SupabaseAuth],
})
export class AppModule {}
```

Module tersebut mendaftarkan guard global, sehingga setiap route kini menjawab `401 Unauthorized` tanpa token yang valid, termasuk token dengan tanda tangan tidak valid, issuer atau audience lain, atau yang sudah kedaluwarsa. Tandai route yang tetap terbuka dengan `@Public()`, dan baca data pengguna dengan `@CurrentUser()`:

```typescript
@@filename(me/me.controller)
import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { SupabaseUser } from '../supabase/supabase-auth.js';

@Controller('me')
export class MeController {
  @Get()
  me(@CurrentUser() user: SupabaseUser) {
    return user;
  }
}
```

> info **Petunjuk** Proyek yang masih menggunakan legacy JWT secret menandatangani token dengan kunci tersebut dan tidak mempublikasikan kunci publik. Teruskan `key: process.env.SUPABASE_JWT_SECRET` alih-alih `jwks`, hingga Anda [bermigrasi ke signing keys](https://supabase.com/docs/guides/auth/signing-keys).

#### Panggil Nest dari browser

Browser mengirim access token yang diberikan oleh Supabase. `getSession()` memperbarui token ketika sudah kedaluwarsa:

```typescript
const { data: { session } } = await supabase.auth.getSession();

const response = await fetch(`${API_URL}/me`, {
  headers: { Authorization: `Bearer ${session.access_token}` },
});
```

Jika browser memanggil Nest dari origin lain, [izinkan origin tersebut](/security/cors) saat aplikasi dimulai:

```typescript
@@filename(main)
app.enableCors({ origin: process.env.WEB_ORIGIN });
```

#### Lakukan query sebagai pengguna, atau sebagai server

`@supabase/supabase-js` adalah client untuk REST API database Anda. Buat tipe dari schema Anda sehingga query pada tabel atau kolom yang tidak ada akan gagal dikompilasi, dan jalankan kembali perintah ini setelah setiap migrasi:

```bash
$ npm i --save @supabase/supabase-js
$ npx supabase gen types typescript --local > src/supabase/database.types.ts
```

Buat satu client untuk server, dan satu per request untuk pengguna. Sebuah client tidak menahan koneksi database, jadi hal itu ringan:

```typescript
@@filename(supabase/supabase.service)
import { Injectable } from '@nestjs/common';
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types.js';

const options = { auth: { persistSession: false, autoRefreshToken: false } };

@Injectable()
export class SupabaseService {
  /** Bypasses row level security. Only for what the server does on its own. */
  readonly admin = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    options,
  );

  /** Queries as the user who sent the token, so row level security applies. */
  forUser(token: string) {
    return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
      ...options,
      accessToken: async () => token,
    });
  }
}
```

Decorator kecil membaca token yang sudah diverifikasi oleh guard:

```typescript
@@filename(supabase/access-token.decorator)
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

export const AccessToken = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { authorization } = context.switchToHttp().getRequest().headers;
  return authorization?.replace(/^Bearer /i, '');
});
```

Utamakan `forUser()` pada route yang bertindak atas nama pengguna. Kebijakan Anda tetap berlaku, sehingga query yang lupa menyertakan filter tetap hanya mengembalikan baris milik pengguna tersebut, dan operasi insert untuk orang lain akan ditolak:

```typescript
@@filename(notes/notes.controller)
import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { AccessToken } from '../supabase/access-token.decorator.js';
import type { SupabaseUser } from '../supabase/supabase-auth.js';
import { SupabaseService } from '../supabase/supabase.service.js';

@Controller('notes')
export class NotesController {
  constructor(private readonly supabase: SupabaseService) {}

  @Get()
  async findAll(@AccessToken() token: string) {
    const { data, error } = await this.supabase.forUser(token).from('notes').select('body');
    if (error) {
      throw error;
    }
    return data;
  }

  @Post()
  async create(
    @AccessToken() token: string,
    @CurrentUser() user: SupabaseUser,
    @Body('body') body: string,
  ) {
    const { error } = await this.supabase.forUser(token).from('notes').insert({ user_id: user.id, body });
    if (error) {
      throw error;
    }
  }
}
```

Gunakan `admin` untuk apa yang dilakukan server atas namanya sendiri, di mana tidak ada pengguna yang terlibat, seperti pada job atau webhook.

#### Lakukan query Postgres secara langsung

Untuk transaksi dan query yang tidak dapat dinyatakan melalui REST API, hubungkan ke database menggunakan [`@nestjs/drizzle`](/data/drizzle) atau [integrasi database](/data/overview) lainnya. Webhook dan job di bawah ini juga menggunakan koneksi ini:

```bash
$ npm i --save @nestjs/drizzle drizzle-orm pg
```

```typescript
DrizzleModule.forRoot({ drizzle, connection: process.env.DATABASE_URL! }),
```

Secara lokal, `DATABASE_URL` adalah `DB_URL` milik stack. Pada proyek yang di-host, Nest adalah backend yang persisten, jadi gunakan [connection string langsung](https://supabase.com/docs/guides/database/connecting-to-postgres), atau shared pooler dalam mode sesi jika host Anda hanya memiliki IPv4. Mode transaksi pada pooler tidak mendukung prepared statements, maupun `LISTEN` yang digunakan oleh backend PostgreSQL milik BullMQ.

Migrasi Supabase tetap menjadi sumber kebenaran utama, sehingga schema Drizzle hanya mendeskripsikan tabel yang akan di-query:

```typescript
@@filename(database/schema)
import { pgTable, text, uuid } from 'drizzle-orm/pg-core';

export const notes = pgTable('notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  body: text('body').notNull(),
});
```

> warning **Peringatan** Row level security tidak melindungi query ini. Peran `postgres` melewatinya, sehingga query tanpa filter akan mengembalikan baris milik semua pengguna, dan setiap query harus memeriksa pemiliknya sendiri.

Untuk tetap menerapkan kebijakan Anda pada query langsung, jalankan query tersebut di dalam transaksi sebagai peran `authenticated`, dengan klaim yang dibaca oleh `auth.uid()`:

```typescript
@@filename(database/row-level-security)
import { Injectable } from '@nestjs/common';
import type { JwtClaims } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

@Injectable()
export class RowLevelSecurity {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  asUser<T>(claims: JwtClaims, work: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`
        select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true),
               set_config('role', 'authenticated', true)
      `);
      return work(tx);
    });
  }
}
```

Kedua pengaturan tersebut berakhir bersama transaksi, sehingga tidak pernah terbawa ke query berikutnya pada koneksi tersebut. Berikut kedua cara tersebut secara berdampingan, dengan `@CurrentSession()` yang memberikan klaim terverifikasi kepada route:

```typescript
@@filename(notes/notes.repository)
import { Injectable } from '@nestjs/common';
import type { JwtClaims } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { RowLevelSecurity } from '../database/row-level-security.js';
import { notes } from '../database/schema.js';
import type { SupabaseUser } from '../supabase/supabase-auth.js';

@Injectable()
export class NotesRepository {
  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly rls: RowLevelSecurity,
  ) {}

  /** Checks the owner itself. */
  findAll(user: SupabaseUser) {
    return this.db.select({ body: notes.body }).from(notes).where(eq(notes.userId, user.id));
  }

  /** Leaves the owner to the table's policy. */
  findAllAsUser(claims: JwtClaims) {
    return this.rls.asUser(claims, (tx) => tx.select({ body: notes.body }).from(notes));
  }
}
```

#### Lindungi API admin

API admin adalah apa yang tidak dapat dilakukan sendiri oleh browser karena membutuhkan secret key. Simpan peran pengguna di dalam `app_metadata`, yang sudah dibaca oleh `SupabaseAuth`, dan atur dari server:

```typescript
await supabase.admin.auth.admin.updateUserById(userId, {
  app_metadata: { role: 'admin' },
});
```

Peran tersebut akan berada di token pengguna berikutnya, sehingga seseorang yang sudah masuk akan mendapatkannya ketika tokennya diperbarui, secara default dalam waktu satu jam.

Periksa peran tersebut dengan [`@nestjs/authorization`](/security/authorization):

```bash
$ npm i --save @nestjs/authorization
```

```typescript
@@filename(admin/admin.policy)
import { Policy } from '@nestjs/authorization';
import type { SupabaseUser } from '../supabase/supabase-auth.js';

@Policy()
export class AdminPolicy {
  manage(user: SupabaseUser | null) {
    return user?.role === 'admin';
  }
}
```

```typescript
@@filename(admin/admin-users.controller)
import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthorizationGuard, Can } from '@nestjs/authorization';
import { SupabaseService } from '../supabase/supabase.service.js';
import { AdminPolicy } from './admin.policy.js';

@UseGuards(AuthorizationGuard)
@Can(AdminPolicy, 'manage')
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly supabase: SupabaseService) {}

  @Get()
  async findAll() {
    const { data, error } = await this.supabase.admin.auth.admin.listUsers();
    if (error) {
      throw error;
    }
    return data.users.map(({ id, email }) => ({ id, email }));
  }
}
```

Daftarkan module dengan `AuthorizationModule.forRoot({{ '{' }} globalGuard: false {{ '}' }})`, dan `AdminPolicy` di dalam `providers`. Guard globalnya aktif secara default dan menolak setiap route yang tidak memiliki `@Can()`, yang juga akan menutup route-route di atas. Tamu mendapatkan `401`, sedangkan pengguna tanpa peran tersebut mendapatkan `403`.

#### Terima webhook Stripe

[`@nestjs/webhooks`](/http/webhooks) memverifikasi tanda tangan webhook dan mengingat event mana yang sudah diproses. Module ini menyimpan state-nya di database Anda melalui `@nestjs/outbox`, di dalam schema tersendiri. API Supabase tidak menyajikan schema tersebut sehingga tetap bersifat privat:

```bash
$ npm i --save @nestjs/webhooks @nestjs/outbox
```

Tanda tangan mencakup byte persis yang dikirim oleh Stripe, jadi buat aplikasi dengan `rawBody`:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule, { rawBody: true });
```

Sebutkan pengirim di dalam `receivers` milik module, beserta signing secret dari dasbor Stripe atau dari `stripe listen`. Aplikasi ini hanya menerima webhook, sehingga tidak memerlukan salah satu dari kedua background worker:

```typescript
OutboxModule.forRoot({ relay: { enabled: false } }),
WebhooksModule.forRoot({
  worker: { enabled: false },
  receivers: {
    stripe: { scheme: 'stripe', secret: process.env.STRIPE_WEBHOOK_SECRET! },
  },
}),
```

Daftarkan kedua store di dalam `providers`. `migrate: true` membuat schema-nya saat startup, yang cocok untuk pengembangan (lihat [Deployment](/recipes/supabase#deployment) untuk produksi):

```typescript
{
  provide: PostgresOutboxStore,
  inject: [getDrizzleToken(), OutboxStorage],
  useFactory: (db: NodePgDatabase, storage: OutboxStorage) =>
    new PostgresOutboxStore({ executor: fromDrizzle(db), migrate: true }, storage),
},
{
  provide: PostgresWebhookStore,
  inject: [getDrizzleToken(), WebhooksStorage],
  useFactory: (db: NodePgDatabase, storage: WebhooksStorage) =>
    new PostgresWebhookStore({ executor: fromDrizzle(db), migrate: true }, storage),
},
```

Tambahkan tabel untuk data yang diubah oleh webhook. Hanya Nest yang membacanya, dan row level security tanpa kebijakan menjaganya agar tidak dapat diakses dari browser. Tambahkan ke dalam migrasi baru:

```sql
create table public.subscriptions (
  stripe_customer text primary key,
  active boolean not null,
  expires_at timestamptz
);

alter table public.subscriptions enable row level security;
```

```typescript
@@filename(database/schema)
import { boolean, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const subscriptions = pgTable('subscriptions', {
  stripeCustomer: text('stripe_customer').primaryKey(),
  active: boolean('active').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
});
```

Route tersebut diberi `@Public()`, karena tanda tanganlah yang mengautentikasinya, dan tanda tangan yang tidak valid akan mendapatkan `401`. `processInTransaction()` mencatat id event di dalam transaksi yang sama dengan perubahan Anda, sehingga pengiriman ulang tidak mengubah apa pun:

```typescript
@@filename(billing/stripe-webhooks.controller)
import { Controller, HttpCode, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { IncomingWebhook, VerifyWebhook } from '@nestjs/webhooks';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { subscriptions } from '../database/schema.js';

interface StripeEvent {
  id: string;
  type: string;
  data: { object: { customer: string; status: string; cancel_at: number | null } };
}

@Public()
@Controller('webhooks/stripe')
export class StripeWebhooksController {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  @Post()
  @HttpCode(200)
  @VerifyWebhook('stripe')
  async receive(@IncomingWebhook() webhook: IncomingWebhook<StripeEvent>) {
    const { type, data } = webhook.payload;
    if (type !== 'customer.subscription.updated') {
      return;
    }
    const { customer, status, cancel_at } = data.object;
    const values = {
      active: status === 'active',
      expiresAt: cancel_at ? new Date(cancel_at * 1000) : null,
    };
    await this.db.transaction(async (tx) =>
      webhook.processInTransaction(tx, async () => {
        await tx
          .insert(subscriptions)
          .values({ stripeCustomer: customer, ...values })
          .onConflictDoUpdate({ target: subscriptions.stripeCustomer, set: values });
      }),
    );
  }
}
```

Untuk mencobanya, teruskan event ke aplikasi Anda dengan [Stripe CLI](https://docs.stripe.com/stripe-cli), yang akan mencetak signing secret untuk dimasukkan ke dalam `STRIPE_WEBHOOK_SECRET`:

```bash
$ stripe listen --forward-to localhost:3000/webhooks/stripe
$ stripe trigger customer.subscription.updated
```

#### Jalankan tugas terjadwal

Ada dua cara untuk menjalankan tugas (job) di Nest. Keduanya bekerja pada jumlah instance berapa pun, dan setiap eksekusi terjadi pada salah satunya:

|  | `@nestjs/schedule` dengan `@nestjs/locks` | BullMQ |
| --- | --- | --- |
| **Di mana dijalankan** | Di instance yang memegang lease | Di worker yang mengambilnya |
| **Jika eksekusi gagal** | Menunggu tick berikutnya | Mencoba ulang, dengan backoff |
| **Jika semua instance mati** | Tick terlewat | Job menunggu di dalam antrean |
| **Apa yang ditambahkan ke Postgres** | Satu tabel | Schema tersendiri |
| **Apa lagi yang dilakukan** | Tidak ada lagi | Job yang dimasukkan ke antrean dari kode Anda, prioritas, dan flow |
| **Pilih untuk** | Job yang aman untuk dilewati, karena tick berikutnya akan mengejarnya | Job yang tidak boleh hilang, atau berjalan lama |

Keduanya dapat memanggil kode yang sama:

```typescript
@@filename(billing/subscriptions.service)
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, lt } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { subscriptions } from '../database/schema.js';

@Injectable()
export class SubscriptionsService {
  constructor(@InjectDrizzle() private readonly db: NodePgDatabase) {}

  /** Catches a subscription whose cancellation event never arrived. */
  async expireOverdue() {
    await this.db
      .update(subscriptions)
      .set({ active: false })
      .where(and(eq(subscriptions.active, true), lt(subscriptions.expiresAt, new Date())));
  }
}
```

> info **Petunjuk** [Supabase Cron](https://supabase.com/docs/guides/cron) menjadwalkan SQL di dalam Postgres tanpa melibatkan aplikasi. Ini cocok untuk tugas yang hanya berupa SQL, seperti menghapus baris lama.

##### Dengan `@nestjs/schedule` dan `@nestjs/locks`

[`@nestjs/schedule`](/application/task-scheduling) menjalankan job di dalam aplikasi, tepat di sebelah kode yang dipanggilnya. Secara bawaan, ia menjalankan job pada setiap instance. [`@nestjs/locks`](/reliability/locks) menambahkan `@OnOneInstance()`: instance pertama yang berjalan mengambil lease dan menjalankan setiap tick selama aktif, sedangkan yang lain melewatkannya. Ketika berhenti, instance lain mengambil alih, sekitar satu detik setelah shutdown yang bersih dan dalam 30 detik setelah crash:

```bash
$ npm i --save @nestjs/schedule @nestjs/locks
```

```typescript
@@filename(billing/expire-subscriptions.job)
import { Injectable } from '@nestjs/common';
import { OnOneInstance } from '@nestjs/locks';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SubscriptionsService } from './subscriptions.service.js';

@Injectable()
export class ExpireSubscriptionsJob {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Cron(CronExpression.EVERY_HOUR)
  @OnOneInstance({ key: 'subscriptions:expire' })
  async run() {
    await this.subscriptions.expireOverdue();
  }
}
```

```typescript
ScheduleModule.forRoot(),
LocksModule.forRoot(),
```

Lease harus disimpan di tempat yang dibagikan oleh semua instance, dan di produksi aplikasi menolak untuk berjalan jika hanya menggunakan store in-memory bawaan. Simpan di database Anda, dengan sebuah tabel di dalam migration baru:

```sql
create table public.locks (
  key text primary key,
  owner text,
  fencing_token bigint not null,
  expires_at timestamptz not null
);

alter table public.locks enable row level security;

create sequence public.locks_fencing_token_seq;
```

Kemudian salin tabel Drizzle dan `DrizzleLockStore` dari [Simpan lock di database Anda](/reliability/locks#simpan-lock-di-database-anda), lalu tambahkan store tersebut ke `providers`.

##### Dengan BullMQ

[BullMQ](/application/queues) menyimpan job di dalam queue, dengan retry dan backoff. Biasanya berjalan di Redis, dan juga memiliki backend PostgreSQL, sehingga di Supabase ia dapat menggunakan database yang sudah Anda miliki:

```bash
$ npm i --save @nestjs/bullmq bullmq
```

```typescript
BullModule.forRoot({
  backendFactory: createPostgresBackend,
  connection: { connectionString: process.env.DATABASE_URL!, migrate: true },
}),
BullModule.registerQueue({ name: 'billing' }),
```

`migrate: true` membuat schema `bullmq` saat startup, yang tidak dilayani oleh API Supabase. Migration tersebut mengambil advisory lock, sehingga beberapa instance yang mulai bersamaan hanya menerapkannya satu kali.

> info **Petunjuk** Untuk menggunakan Redis, instal `ioredis` dan ganti opsi tersebut dengan `connection: {{ '{' }} host, port {{ '}' }}`. Tidak ada hal lain yang berubah.

Job scheduler membuat job pada setiap tick. ID tersebut menjadikannya satu jadwal, berapa pun jumlah instance yang mendeklarasikannya:

```typescript
@@filename(billing/billing.scheduler)
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

@Injectable()
export class BillingScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue('billing') private readonly billing: Queue) {}

  async onApplicationBootstrap() {
    await this.billing.upsertJobScheduler(
      'expire-subscriptions',
      { pattern: '0 * * * *' },
      {
        name: 'expire-subscriptions',
        opts: { attempts: 3, backoff: { type: 'exponential', delay: 1000 } },
      },
    );
  }
}
```

Processor menjalankannya pada instance mana pun yang sedang luang:

```typescript
@@filename(billing/billing.processor)
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { SubscriptionsService } from './subscriptions.service.js';

@Processor('billing')
export class BillingProcessor extends WorkerHost {
  constructor(private readonly subscriptions: SubscriptionsService) {
    super();
  }

  async process(job: Job) {
    if (job.name === 'expire-subscriptions') {
      await this.subscriptions.expireOverdue();
    }
  }
}
```

Queue yang sama menerima job dari kode Anda sendiri, seperti route yang tidak seharusnya menunggu email. Lakukan inject dengan `@InjectQueue('billing')`, dan tambahkan case untuk job tersebut ke processor:

```typescript
await this.billing.add('send-invoice', { customer }, {
  attempts: 3,
  backoff: { type: 'exponential', delay: 1000 },
});
```

#### Menyerahkan unggahan berkas

Browser dapat mengunggah langsung ke Supabase Storage, di bawah policy pada tabel `storage.objects`. Ketika keputusan berada di sisi server, seperti kuota atau paket berbayar, jaga bucket tetap privat dan biarkan Nest menandatangani setiap unggahan. Buat bucket dalam sebuah migration:

```sql
insert into storage.buckets (id, name, public) values ('uploads', 'uploads', false);
```

```typescript
@@filename(uploads/uploads.controller)
import { randomUUID } from 'node:crypto';
import { Controller, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { SupabaseUser } from '../supabase/supabase-auth.js';
import { SupabaseService } from '../supabase/supabase.service.js';

@Controller('uploads')
export class UploadsController {
  constructor(private readonly supabase: SupabaseService) {}

  @Post()
  async create(@CurrentUser() user: SupabaseUser) {
    const path = `${user.id}/${randomUUID()}`;
    const { data, error } = await this.supabase.admin.storage.from('uploads').createSignedUploadUrl(path);
    if (error) {
      throw error;
    }
    return { path: data.path, token: data.token };
  }
}
```

Browser kemudian mengunggah langsung ke Supabase, sehingga berkas tidak pernah melewati aplikasi Anda:

```typescript
await supabase.storage.from('uploads').uploadToSignedUrl(path, token, file);
```

Untuk mengembalikan berkas, `createSignedUrl(path, 60)` pada admin client membuat tautan yang berlaku selama 60 detik.

#### Menguji dengan stack lokal

Pengujian end-to-end dapat menggunakan token asli dan policy asli Anda, karena stack menyediakan keduanya. Letakkan di `test/`, lalu jalankan `npx supabase start` dan `npx supabase db reset` sebelumnya:

```typescript
@@filename(notes.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { SupabaseService } from '../src/supabase/supabase.service.js';

describe('Notes', () => {
  let app: INestApplication;

  const signUp = async () => {
    const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.signUp({
      email: `${randomUUID()}@example.test`,
      password: randomUUID(),
    });
    if (error) {
      throw error;
    }
    return { id: data.user!.id, token: data.session!.access_token };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('shows a user only their own notes', async () => {
    const [alice, bob] = [await signUp(), await signUp()];
    await app.get(SupabaseService).admin.from('notes').insert([
      { user_id: alice.id, body: 'from alice' },
      { user_id: bob.id, body: 'from bob' },
    ]);

    const { body } = await request(app.getHttpServer())
      .get('/notes')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);

    expect(body).toEqual([{ body: 'from alice' }]);
  });
});
```

#### Memindahkan Edge Function ke Nest

Sebagian besar fungsi memiliki padanan langsung, dan Anda dapat memindahkannya satu per satu, karena keduanya menggunakan token dan database yang sama:

| Di Edge Function | Di Nest |
| --- | --- |
| Membaca header `Authorization` dan memanggil `supabase.auth.getUser()` | `SupabaseAuth` dan `@CurrentUser()` |
| Client yang dibuat dengan header pemanggil | `SupabaseService.forUser()` |
| Client yang dibuat dengan secret key | `SupabaseService.admin` |
| Memverifikasi signature Stripe secara manual | `@VerifyWebhook('stripe')` |
| `pg_cron` memanggil fungsi melalui HTTP | `@Cron()`, atau job scheduler BullMQ |
| `supabase secrets set` | Variabel lingkungan host Anda |
| `supabase.functions.invoke('name')` di browser | `fetch()` dengan access token |

#### Module yang sudah selesai

Berikut semua bagian di atas yang telah dihubungkan bersama, dengan kedua cara menjalankan job, yang salah satunya akan Anda pertahankan:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { DrizzleModule, getDrizzleToken } from '@nestjs/drizzle';
import { LocksModule } from '@nestjs/locks';
import { OutboxModule, OutboxStorage } from '@nestjs/outbox';
import { PostgresOutboxStore } from '@nestjs/outbox/postgres';
import { ScheduleModule } from '@nestjs/schedule';
import { WebhooksModule, WebhooksStorage } from '@nestjs/webhooks';
import { fromDrizzle, PostgresWebhookStore } from '@nestjs/webhooks/postgres';
import { createPostgresBackend } from 'bullmq';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { AdminUsersController } from './admin/admin-users.controller.js';
import { AdminPolicy } from './admin/admin.policy.js';
import { BillingProcessor } from './billing/billing.processor.js';
import { BillingScheduler } from './billing/billing.scheduler.js';
import { ExpireSubscriptionsJob } from './billing/expire-subscriptions.job.js';
import { StripeWebhooksController } from './billing/stripe-webhooks.controller.js';
import { SubscriptionsService } from './billing/subscriptions.service.js';
import { DrizzleLockStore } from './database/drizzle-lock.store.js';
import { RowLevelSecurity } from './database/row-level-security.js';
import { MeController } from './me/me.controller.js';
import { NotesController } from './notes/notes.controller.js';
import { NotesRepository } from './notes/notes.repository.js';
import { SupabaseAuth } from './supabase/supabase-auth.js';
import { SupabaseService } from './supabase/supabase.service.js';
import { UploadsController } from './uploads/uploads.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot(), // first, as the lines below read process.env
    AuthenticationModule.forRoot({}),
    AuthorizationModule.forRoot({ globalGuard: false }),
    DrizzleModule.forRoot({ drizzle, connection: process.env.DATABASE_URL! }),
    OutboxModule.forRoot({ relay: { enabled: false } }),
    WebhooksModule.forRoot({
      worker: { enabled: false },
      receivers: {
        stripe: { scheme: 'stripe', secret: process.env.STRIPE_WEBHOOK_SECRET! },
      },
    }),
    // Jobs with @nestjs/schedule and @nestjs/locks
    ScheduleModule.forRoot(),
    LocksModule.forRoot(),
    // Jobs with BullMQ
    BullModule.forRoot({
      backendFactory: createPostgresBackend,
      connection: { connectionString: process.env.DATABASE_URL!, migrate: true },
    }),
    BullModule.registerQueue({ name: 'billing' }),
  ],
  controllers: [
    MeController,
    NotesController,
    AdminUsersController,
    StripeWebhooksController,
    UploadsController,
  ],
  providers: [
    SupabaseAuth,
    SupabaseService,
    RowLevelSecurity,
    NotesRepository,
    AdminPolicy,
    SubscriptionsService,
    {
      provide: PostgresOutboxStore,
      inject: [getDrizzleToken(), OutboxStorage],
      useFactory: (db: NodePgDatabase, storage: OutboxStorage) =>
        new PostgresOutboxStore({ executor: fromDrizzle(db), migrate: true }, storage),
    },
    {
      provide: PostgresWebhookStore,
      inject: [getDrizzleToken(), WebhooksStorage],
      useFactory: (db: NodePgDatabase, storage: WebhooksStorage) =>
        new PostgresWebhookStore({ executor: fromDrizzle(db), migrate: true }, storage),
    },
    // Jobs with @nestjs/schedule and @nestjs/locks
    ExpireSubscriptionsJob,
    DrizzleLockStore,
    // Jobs with BullMQ
    BillingScheduler,
    BillingProcessor,
  ],
})
export class AppModule {}
```

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableCors({ origin: process.env.WEB_ORIGIN });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

`enableShutdownHooks()` memungkinkan job yang sedang berjalan selesai dan meneruskan lease-nya saat deploy menghentikan sebuah instance.

#### Deployment

Nest di-deploy terpisah dari Supabase, di platform mana pun yang menjalankan Node.js (lihat [Deployment](/deployment)). Hosting di dekat region database Anda, karena setiap query melintasi jarak tersebut.

Terapkan migration Anda ke proyek yang di-host:

```bash
$ npx supabase link --project-ref your-project-ref
$ npx supabase db push
```

Atur variabel lingkungan yang sama di host Anda, dengan nilai proyek yang di-host dan connection string dari [Query Postgres secara langsung](/recipes/supabase#lakukan-query-postgres-secara-langsung). Setiap instance membuka koneksinya sendiri, untuk Drizzle dan untuk BullMQ, jadi hitunglah terhadap [batas koneksi](https://supabase.com/docs/guides/database/connection-management) proyek Anda.

Store webhook tidak seharusnya mengubah schema saat versi baru sedang boot, di tengah rolling deploy. Hapus `migrate: true` dari keduanya, dan terapkan migration mereka sebagai langkah sebelum versi baru dimulai, dengan `DATABASE_URL` yang sudah diatur. Milik BullMQ dapat dibiarkan, karena berjalan dalam satu transaksi di bawah advisory lock:

```bash
$ npx @nestjs/webhooks migrate
$ npx @nestjs/outbox migrate
```
