### Resilience

`@nestjs/resilience` menambahkan retry, timeout, circuit breaker, bulkhead, dan fallback ke controller, resolver, message handler, dan gateway sebagai decorator.

Cepat atau lambat, setiap aplikasi yang memanggil sistem lain akan menemui sistem yang lambat atau mati. Tanpa rencana, dependensi yang lambat akan mengikat request handler Anda, client Anda menunggu hingga timeout mereka sendiri aktif, dan retry dari setiap lapisan menambah beban lebih besar lagi pada layanan yang sudah kewalahan.

`@nestjs/resilience` memberi Anda alat-alat yang biasa digunakan sebagai decorator: **retry**, **timeout**, **circuit breaker**, **bulkhead**, dan **fallback**. Semuanya berlaku pada **entrypoint** aplikasi Anda, yaitu controller, resolver GraphQL, message handler microservice, dan gateway WebSocket. Untuk kode di dalam service, pengaturan yang sama tersedia sebagai objek policy. Satu interceptor global tunggal menerapkan decorator tersebut, sehingga perilakunya sama pada setiap transport, dan setiap kegagalan menjadi error asli milik transport tersebut. Melalui HTTP, misalnya, timeout menjawab `504 Gateway Timeout` dan breaker yang terbuka menjawab `503 Service Unavailable` dengan header `Retry-After`.

Dalam tutorial ini Anda akan memperkuat API pesanan dari sebuah toko daring untuk makanan dan perlengkapan kucing. Proses checkout meminta penawaran harga kepada kurir pengiriman, dan API penawaran harga kurir tersebut lambat bahkan di kondisi terbaiknya serta sesekali mati. Di akhir tutorial, kurir yang lambat paling lama hanya memakan waktu sekitar tiga detik saat checkout. Begitu kurir diketahui sedang mati, checkout berhenti menunggunya sama sekali: pelanggan melihat ongkos kirim tarif flat alih-alih error, dan background job berhenti memanggil kurir hingga pulih.

#### Prasyarat

Tutorial ini mengasumsikan adanya `OrdersModule` yang mengekspor `OrdersService`. Service tersebut memerlukan method berikut: `findOne(id)` (yang melempar `NotFoundException` untuk id yang tidak dikenal), `findAll()`, `update(id, changes)`, dan `exportCsv()`. Bentuk pesanan terlihat seperti ini:

```typescript
@@filename(orders/order)
export interface OrderItem {
  productId: string;
  quantity: number;
  price: number;
}

export interface Order {
  id: string;
  userId: string;
  items: OrderItem[];
  total: number;
  status: 'pending' | 'paid' | 'shipped';
}

export function subtotal(order: Order): number {
  return order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}
```

Pasang package:

```bash
$ npm i --save @nestjs/resilience
```

[Mencoba ulang POST dengan aman](/reliability/resilience#ulangi-retry-post-secara-aman) juga menggunakan `@nestjs/idempotency` (lihat [Idempotency keys](/reliability/idempotency)).

#### Daftarkan module

Impor `ResilienceModule` ke dalam root module. Konfigurasikan nilai default field dan satu preset bernama, `carrier`, yang menjelaskan bagaimana aplikasi harus memperlakukan kurir:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { ResilienceModule } from '@nestjs/resilience';
import { OrdersModule } from './orders/orders.module.js';
import { ShippingModule } from './shipping/shipping.module.js';

@Module({
  imports: [
    ResilienceModule.forRoot({
      defaults: {
        timeout: '5s',
        retry: { attempts: 3, backoff: { delay: '200ms', maxDelay: '2s' } },
      },
      presets: {
        carrier: {
          timeout: '2s',
          retry: { attempts: 2 },
          circuitBreaker: { failureRateThreshold: 50, minimumCalls: 10, openDuration: '30s' },
        },
      },
    }),
    OrdersModule,
    ShippingModule,
  ],
})
export class AppModule {}
```

Kedua opsi tersebut memiliki fungsi yang berbeda:

- `defaults` mengisi field pada setiap tahap yang diaktifkan oleh decorator atau preset. Nilai default tidak pernah mengaktifkan suatu tahap dengan sendirinya. Di sini, retry pertama-tama menunggu waktu acak antara 0 hingga 200 ms (`delay`), lalu hingga 400 ms, berlipat ganda setiap kali hingga 2 detik (`maxDelay`). `@Timeout()` tanpa argumen berarti 5 detik.
- `presets` menyimpan kumpulan tahap yang dinamai, biasanya satu untuk setiap dependensi. Preset `carrier` memberi setiap percobaan waktu 2 detik, melakukan paling banyak 2 percobaan, dan menambahkan circuit breaker. Breaker tersebut **dipakai bersama dengan nama `carrier`** oleh setiap route, handler, dan service yang menggunakan preset tersebut. Kurir adalah satu dependensi, sehingga mendapatkan satu breaker.

Setiap opsi bernilai waktu menerima milidetik atau string seperti `'200ms'`, `'2s'`, atau `'30s'`.

Module ini bersifat global, jadi imporlah sekali saja di dalam root module. Module ini mendaftarkan satu interceptor di seluruh aplikasi, yang tidak melakukan apa pun untuk handler tanpa decorator resilience selain pemetaan error. Module ini memeriksa konfigurasinya saat bootstrap: nama preset yang tidak dikenal, durasi atau angka yang tidak valid (seperti `NaN` dari variabel lingkungan yang belum disetel), method fallback yang hilang, atau satu nama breaker yang dikonfigurasi dengan dua cara berbeda akan menggagalkan proses boot alih-alih request pertama. Gunakan `ResilienceModule.forRootAsync()` untuk membangun opsi dari konfigurasi.

#### Tetapkan batas waktu pada route penawaran harga

Mulailah dengan client untuk kurir. Setiap method menerima `AbortSignal` dan meneruskannya ke `fetch()`:

```typescript
@@filename(shipping/carrier.client)
import { Injectable } from '@nestjs/common';
import type { Order } from '../orders/order.js';

export interface ShippingQuote {
  service: string;
  price: number;
  estimatedDays: number;
}

export interface Shipment {
  id: string;
  reference: string;
  trackingNumber: string;
}

export class CarrierError extends Error {
  constructor(readonly status: number) {
    super(`The carrier answered with status ${status}`);
  }
}

@Injectable()
export class CarrierClient {
  private readonly baseUrl = process.env.CARRIER_URL ?? 'https://api.carrier.example.com';

  getQuotes(order: Order, signal: AbortSignal): Promise<ShippingQuote[]> {
    return this.post('/v2/quotes', { reference: order.id, items: order.items }, signal);
  }

  /** The carrier returns the existing shipment when it has seen the reference before. */
  createShipment(order: Order, signal: AbortSignal): Promise<Shipment> {
    return this.post('/v2/shipments', { reference: order.id, items: order.items }, signal);
  }

  private async post<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) {
      throw new CarrierError(response.status);
    }
    return (await response.json()) as T;
  }
}
```

Service meneruskan signal tersebut. Service ini juga memiliki daftar harga tarif flat dan method pemesanan, yang digunakan oleh circuit breaker dan POST yang dicoba ulang di bawah ini:

```typescript
@@filename(shipping/shipping.service)
import { Injectable } from '@nestjs/common';
import { OrdersService } from '../orders/orders.service.js';
import { CarrierClient, type Shipment, type ShippingQuote } from './carrier.client.js';

@Injectable()
export class ShippingService {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly carrierClient: CarrierClient,
  ) {}

  async getQuotes(orderId: string, signal: AbortSignal): Promise<ShippingQuote[]> {
    const order = await this.ordersService.findOne(orderId);
    return this.carrierClient.getQuotes(order, signal);
  }

  flatRateQuotes(): ShippingQuote[] {
    return [{ service: 'flat-rate', price: 4.99, estimatedDays: 5 }];
  }

  async createShipment(orderId: string, signal: AbortSignal): Promise<Shipment> {
    const order = await this.ordersService.findOne(orderId);
    return this.carrierClient.createShipment(order, signal);
  }
}
```

Sekarang route-nya. `@Resilience('carrier')` menerapkan preset, dan `@Signal()` menyuntikkan `AbortSignal` milik percobaan saat ini:

```typescript
@@filename(shipping/shipping.controller)
import { Controller, Get, Query } from '@nestjs/common';
import { Resilience, Signal, Timeout } from '@nestjs/resilience';
import { ShippingService } from './shipping.service.js';

@Controller('shipping')
export class ShippingController {
  constructor(private readonly shippingService: ShippingService) {}

  @Get('quotes')
  @Resilience('carrier')
  @Timeout('1.5s')
  getQuotes(@Query('orderId') orderId: string, @Signal() signal: AbortSignal) {
    return this.shippingService.getQuotes(orderId, signal);
  }
}
```

Daftarkan `CarrierClient` dan `ShippingService` sebagai provider, serta `ShippingController` sebagai controller, pada `ShippingModule` yang mengimpor `OrdersModule`.

Checkout tidak bisa menunggu lama, jadi `@Timeout('1.5s')` memberikan batas waktu yang lebih ketat pada route ini dibandingkan preset. Pengaturan diselesaikan **tahap demi tahap**: decorator pada handler mengungguli preset untuk tahapnya sendiri, dan preset tetap menyediakan retry dan breaker. `@Timeout()` tanpa argumen akan menggunakan 2 detik milik preset, dan hanya beralih ke `defaults.timeout` jika tidak ada preset atau `@Timeout()` tingkat class yang menetapkan durasi.

Ketika waktu suatu percobaan habis, tiga hal terjadi:

1. Percobaan ditolak dengan `ResilienceTimeoutError`.
2. Signal dibatalkan dengan error yang sama. `fetch()` menolak dan menutup koneksi, sehingga tidak ada yang terus menunggu jawaban yang tidak akan dibaca siapa pun. Pembatalan bersifat kooperatif: kode yang mengabaikan signal akan terus berjalan di latar belakang, dan hasilnya dibuang.
3. Karena `GET` adalah method yang aman, retry dari preset melakukan percobaan kedua. Hanya pipe, interceptor dalam, dan handler yang dijalankan ulang. Guard dan middleware berjalan satu kali per request.

Jika percobaan kedua juga mengalami timeout, client mendapatkan `504`:

```json
{
  "statusCode": 504,
  "error": "Gateway Timeout",
  "message": "The operation timed out",
  "code": "TIMEOUT"
}
```

Timeout berlaku **per percobaan**, sehingga kurir yang macet memakan waktu sekitar 3,2 detik pada route ini: dua percobaan masing-masing 1,5 detik ditambah backoff hingga 200 ms. Status yang digunakan sengaja 504 alih-alih 408. Status 408 menyatakan bahwa _client_ terlalu lambat dalam mengirim request-nya, dan beberapa client serta proxy mengulangi 408 secara otomatis, bahkan untuk request `POST`.

Error dari client bukanlah kegagalan. Request untuk pesanan yang tidak dikenal melempar `NotFoundException` sebelum kurir dipanggil. Route menjawab 404, dan tidak dicoba ulang maupun dihitung oleh breaker.

> info **Petunjuk** Kode yang tidak dapat menerima signal sebagai parameter dapat menyuntikkan `ResilienceContext` dan membaca `signal` serta `attempt`-nya. Ia membaca percobaan saat ini dari `AsyncLocalStorage`, sehingga berfungsi di service mana pun yang dipanggil handler, pada setiap transport. Objek policy yang digunakan di dalam percobaan juga mewarisi signal-nya, sehingga timeout pada route turut menghentikan retry milik policy tersebut.

#### Gagal cepat dengan circuit breaker

Breaker milik preset mencatat hasil dari setiap percobaan. Breaker `carrier` terbuka setelah melihat setidaknya `minimumCalls` (10) pemanggilan, dan setidaknya `failureRateThreshold` (50%) di antaranya gagal. Secara default, ia melihat 20 pemanggilan terakhir. Setiap error dihitung sebagai kegagalan, termasuk timeout, kecuali error client dan penolakan dari policy lain. Error client adalah `HttpException` 4xx, atau error lain dengan property `status` atau `statusCode` 4xx. Hal itu mencakup `CarrierError`: saat kurir menjawab `422` untuk request yang tidak valid, kurir tidak sedang mati, jadi breaker mengabaikan error tersebut dan retry tidak mengulanginya. `408` atau `429` dari kurir adalah pengecualian, karena itu berarti kurir sedang menolak beban, sehingga dihitung seperti `5xx`. `HttpException` dengan salah satu status tersebut tetap merupakan error client: handler melemparkannya untuk menjawab pemanggilnya sendiri, dan itu tidak mencerminkan kondisi kurir. Untuk mengubah apa yang dihitung, teruskan fungsi `recordIf` di dalam opsi breaker.

Selama breaker dalam keadaan **terbuka**, pemanggilan langsung gagal dan kurir tidak dipanggil sama sekali. Client mendapatkan `503` dengan header `Retry-After`: jumlah detik hingga breaker mengizinkan satu pemanggilan probe lewat. Retry membungkus breaker, sehingga penolakan tidak pernah dicoba ulang.

Setelah `openDuration` (30 detik), breaker menjadi **half-open**. Ia mengizinkan satu pemanggilan probe lewat (lihat `halfOpenMaxCalls`). Jika probe berhasil, breaker menutup dan memulai kembali dengan jendela kosong. Jika gagal, breaker terbuka selama 30 detik lagi. Breaker tidak menggunakan timer untuk ini. Ia memeriksa statusnya pada pemanggilan berikutnya.

Status 503 memang benar, tetapi checkout bisa berbuat lebih baik. Tambahkan fallback yang menyajikan penawaran harga tarif flat selama kurir diketahui sedang mati (impor `Fallback` dan `CircuitOpenError` dari `@nestjs/resilience`):

```typescript
@@filename(shipping/shipping.controller)
@Get('quotes')
@Resilience('carrier')
@Timeout('1.5s')
@Fallback('flatRateQuotes', {
  handleIf: (error) => error instanceof CircuitOpenError,
})
getQuotes(@Query('orderId') orderId: string, @Signal() signal: AbortSignal) {
  return this.shippingService.getQuotes(orderId, signal);
}

flatRateQuotes() {
  return this.shippingService.flatRateQuotes();
}
```

`@Fallback()` menerima nama method pada class yang sama, atau sebuah fungsi. TypeScript memeriksa bahwa class tersebut memiliki method dengan nama itu. Fallback dipanggil dengan error dan `ExecutionContext`, dan apa pun yang dikembalikannya menjadi response. Nilainya dapat berupa sebuah nilai biasa, `Promise`, atau `Observable`. Fallback adalah tahap paling luar, sehingga ia juga melihat penolakan dari breaker.

Secara default, fallback menggantikan setiap error kecuali error client. Opsi `handleIf` mempersempit cakupan tersebut. Tarif flat merugikan toko untuk paket berat, seperti karung pasir kucing, jadi di sini tarif flat adalah pilihan terakhir: hanya disajikan ketika breaker menyatakan kurir sedang mati, dan satu jawaban yang lambat tetap mendapatkan 504.

> info **Petunjuk** Untuk melihat breaker dari kode Anda sendiri, suntikkan `ResilienceService` dan panggil `circuitBreaker('carrier')`. Breaker menyediakan `state` dan `stats`, dan Anda dapat memaksanya terbuka atau tertutup dengan `trip()` dan `reset()`.

#### Batasi ekspor CSV konkuren dengan bulkhead

Back office mengunduh seluruh pesanan sebagai berkas CSV. Pembuatan berkas tersebut membaca setiap pesanan dan memberatkan database maupun CPU. Dua ekspor sekaligus masih aman, tetapi dua puluh ekspor akan memperlambat checkout bagi semua pengguna. Bulkhead membatasi berapa banyak yang berjalan pada saat bersamaan:

```typescript
@@filename(orders/orders.controller)
import { Controller, Get, Header } from '@nestjs/common';
import { Bulkhead } from '@nestjs/resilience';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('export')
  @Header('Content-Type', 'text/csv')
  @Bulkhead({ maxConcurrent: 2, maxQueue: 3, queueTimeout: '10s' })
  export() {
    return this.ordersService.exportCsv();
  }
}
```

Dua ekspor berjalan pada saat bersamaan. Hingga tiga ekspor lainnya menunggu slot, maksimal 10 detik masing-masing. Request keenam langsung menerima `503`, begitu pula request yang menunggu setelah batas 10 detiknya habis:

```json
{
  "statusCode": 503,
  "error": "Service Unavailable",
  "message": "Server is at capacity",
  "code": "BULKHEAD_FULL"
}
```

Status 503 ini tidak menyertakan header `Retry-After`, karena tidak ada yang tahu kapan sebuah slot akan kosong. Statusnya adalah 503 alih-alih 429 karena 429 menyalahkan laju request klien, sementara bulkhead yang penuh berarti server sedang berada di kapasitas penuh untuk semua pengguna.

Sebuah slot tetap terpakai sampai handler selesai, atau sampai timeout pada route menyerah pada percobaan tersebut. Handler yang mengabaikan signal-nya kemudian terus berjalan di latar belakang, di luar hitungan bulkhead, yang merupakan satu alasan lagi untuk meneruskan signal ke setiap pemanggilan yang menerimanya. Bulkhead tanpa nama dimiliki oleh handler-nya, dan didaftarkan menggunakan nama handler tersebut. Untuk membaca bebannya, inject `ResilienceService` dan lihat `bulkhead('OrdersController.export')`, yang memiliki hitungan `active` dan `queued`. Berikan `name` pada bulkhead untuk berbagi satu pool slot di antara beberapa handler.

#### Ulangi (retry) POST secara aman

Sejauh ini, retry hanya terjadi pada `GET`. Hal itu disengaja. Pada HTTP, retry hanya berlaku untuk method yang aman yaitu `GET`, `HEAD`, dan `OPTIONS`, dan pada GraphQL hanya untuk query. Menjalankan `POST` dua kali dapat membuat dua pengiriman, dan package tidak dapat mengetahui apakah hal itu tidak berbahaya. Jadi, retry dari preset akan langsung dilewati pada `POST`. Decorator `@Retry()` yang dipasang langsung pada handler `POST` juga dilewati, dan bootstrap akan memberikan peringatan tentang hal tersebut:

```bash
WARN [ResilienceModule] @Retry() on ShippingController.createShipment() is inactive: it only re-runs safe operations (GET, HEAD, OPTIONS, GraphQL queries). If the handler is safe to repeat, use @Retry({ idempotent: true }).
```

Memesan pengiriman _memang_ aman untuk diulang, karena kurir melakukan deduplikasi pengiriman berdasarkan `reference`, yang merupakan id pesanan. Hal ini penting karena alasan lain juga: pemesanan yang mengalami timeout mungkin saja sudah berhasil di sisi kurir, sehingga retry tetap harus aman. Menetapkan `idempotent: true` pada `@Retry()` adalah cara Anda menyatakan bahwa menjalankan handler dua kali dalam satu request tidak masalah:

```typescript
@@filename(shipping/shipping.controller)
import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { CircuitOpenError, Fallback, Resilience, Retry, Signal, Timeout } from '@nestjs/resilience';
import { ShippingService } from './shipping.service.js';

@Controller('shipping')
export class ShippingController {
  constructor(private readonly shippingService: ShippingService) {}

  @Get('quotes')
  @Resilience('carrier')
  @Timeout('1.5s')
  @Fallback('flatRateQuotes', {
    handleIf: (error) => error instanceof CircuitOpenError,
  })
  getQuotes(@Query('orderId') orderId: string, @Signal() signal: AbortSignal) {
    return this.shippingService.getQuotes(orderId, signal);
  }

  flatRateQuotes() {
    return this.shippingService.flatRateQuotes();
  }

  @Post('shipments')
  @Idempotent()
  @Resilience('carrier')
  @Retry({ idempotent: true })
  createShipment(@Body('orderId') orderId: string, @Signal() signal: AbortSignal) {
    return this.shippingService.createShipment(orderId, signal);
  }
}
```

Decorator `@Retry()` di tingkat handler digabungkan ke dalam retry milik preset, field demi field. Field yang Anda tetapkan akan menang, dan sisanya diambil dari preset, lalu dari `defaults.retry`. Jadi route ini mempertahankan 2 percobaan dari preset dan hanya menambahkan `idempotent: true`. Timeout 2 detik milik preset dan breaker-nya tetap berlaku. Hanya decorator yang dapat menyatakan `idempotent: true`: preset tidak dapat mendeklarasikan bahwa setiap handler yang menggunakannya aman untuk diulang.

`idempotent: true` dan `@Idempotent()` menyelesaikan dua masalah yang berbeda:

- `idempotent: true` mengizinkan **server** menjalankan ulang handler dalam satu request.
- `@Idempotent()` melakukan deduplikasi terhadap retry **klien** atas keseluruhan request. Ketika klien mengulangi request dengan header `Idempotency-Key` yang sama, klien mendapatkan kembali response yang tersimpan dan handler tidak dijalankan lagi.

Daftarkan `IdempotencyModule` **sebelum** `ResilienceModule`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { IdempotencyModule } from '@nestjs/idempotency';
import { ResilienceModule } from '@nestjs/resilience';
import { OrdersModule } from './orders/orders.module.js';
import { ShippingModule } from './shipping/shipping.module.js';

@Module({
  imports: [
    // Import order matters: the first global interceptor runs outermost.
    IdempotencyModule.forRoot({}),
    ResilienceModule.forRoot({
      defaults: {
        timeout: '5s',
        retry: { attempts: 3, backoff: { delay: '200ms', maxDelay: '2s' } },
      },
      presets: {
        carrier: {
          timeout: '2s',
          retry: { attempts: 2 },
          circuitBreaker: { failureRateThreshold: 50, minimumCalls: 10, openDuration: '30s' },
        },
      },
    }),
    OrdersModule,
    ShippingModule,
  ],
})
export class AppModule {}
```

Kedua module mendaftarkan interceptor global, dan yang diimpor lebih dulu berjalan paling luar. Dengan urutan ini:

- Replay, atau `409` untuk kunci yang masih dalam proses, dijawab sebelum retry, breaker, atau timeout apa pun berjalan. Pemesanan yang sudah berhasil akan di-replay bahkan ketika breaker sedang terbuka.
- Semua retry dari satu request terjadi di bawah satu kunci yang diklaim.
- Response yang tersimpan adalah hasil akhir, setelah retry dan fallback apa pun.
- `503` atau `504` adalah response 5xx, sehingga kunci dilepaskan dan klien dapat mencoba lagi nanti dengan kunci yang sama.

Melepaskan kunci pada `504` memiliki risiko tersendiri. Kunci dilepaskan segera setelah timeout memberikan jawaban, tetapi eksekusi yang mengalami timeout mungkin masih berlangsung, atau mungkin sudah sampai ke kurir, sehingga retry dengan kunci yang sama dapat tumpang tindih dengannya. Itulah mengapa efek samping harus aman untuk diulang di sistem downstream, seperti yang dilakukan kurir dengan `reference`. Meneruskan signal, seperti yang dilakukan `createShipment()`, menghentikan pekerjaan lokal lebih cepat.

#### Gunakan kebijakan yang sama di dalam service

Pesanan yang tertunda menyertakan estimasi pengiriman dalam `total`-nya. Setiap 15 menit, sebuah background job menghitung ulang kuotasinya. Job tersebut bukan entrypoint, sehingga menggunakan **objek kebijakan (policy object)**, yang Anda dapatkan dari `ResilienceService`:

```typescript
@@filename(shipping/repricing.service)
import { Injectable, Logger } from '@nestjs/common';
import { CircuitOpenError, ResilienceService, type ResiliencePolicy } from '@nestjs/resilience';
import { subtotal } from '../orders/order.js';
import { OrdersService } from '../orders/orders.service.js';
import { CarrierClient } from './carrier.client.js';

@Injectable()
export class RepricingService {
  private readonly logger = new Logger(RepricingService.name);
  private readonly resiliencePolicy: ResiliencePolicy;

  constructor(
    resilience: ResilienceService,
    private readonly ordersService: OrdersService,
    private readonly carrierClient: CarrierClient,
  ) {
    this.resiliencePolicy = resilience.preset('carrier');
  }

  /** Refreshes the shipping part of every pending order's total. */
  async repricePendingOrders(): Promise<number> {
    const pending = (await this.ordersService.findAll()).filter((order) => order.status === 'pending');
    let repriced = 0;
    for (const order of pending) {
      try {
        const quotes = await this.resiliencePolicy.execute(
          ({ signal }) => this.carrierClient.getQuotes(order, signal),
          { source: 'RepricingService.repricePendingOrders' },
        );
        const shipping = Math.min(...quotes.map((quote) => quote.price));
        await this.ordersService.update(order.id, { total: subtotal(order) + shipping });
        repriced++;
      } catch (error) {
        if (error instanceof CircuitOpenError) {
          this.logger.warn(`The carrier is unavailable, stopping after ${repriced} of ${pending.length} orders`);
          break;
        }
        this.logger.error(`Could not reprice order ${order.id}`, (error as Error).stack);
      }
    }
    return repriced;
  }
}
```

Tambahkan `RepricingService` ke dalam providers dari `ShippingModule`, dan panggil `repricePendingOrders()` dari scheduled job (lihat [Penjadwalan tugas](/application/task-scheduling#cron-job-deklaratif)).

`resilience.preset('carrier')` mengembalikan preset sebagai satu kebijakan. Breaker-nya adalah **instance yang sama** yang digunakan oleh route, sehingga job dan checkout berbagi apa yang mereka ketahui tentang kurir di kedua arah:

- Saat breaker terbuka, job langsung mendapatkan `CircuitOpenError` dan berhenti, alih-alih menghabiskan timeout pada setiap pesanan.
- Jika job adalah yang pertama menemukan bahwa kurir gagal, kegagalannya akan membuka breaker, dan checkout menyajikan tarif tetap tanpa menunggu timeout terlebih dahulu.

Beberapa detail berbeda dari entrypoint:

- `execute()` meneruskan `signal` dan nomor `attempt` dari percobaan tersebut ke fungsi Anda. Opsi `source` memberi label pada event yang dipancarkan oleh pemanggilan ini.
- Pemanggilan yang kembali secara normal dengan hasil buruk, seperti `fetch()` yang melakukan resolve dengan `Response` 503, bukanlah sebuah error, sehingga `retryIf` tidak pernah melihatnya. Tetapkan `retryOnResult(result, attempt)` pada opsi `retry` dari `create()` atau dari preset untuk melakukan retry. Entrypoint mengabaikannya, dan `@Retry()` tidak memiliki opsi tersebut.
- Objek kebijakan tidak memiliki `GET` atau `POST` untuk diperiksa, sehingga retry dari preset **selalu** berlaku. Hanya bungkus pemanggilan yang aman untuk diulang (seperti kuotasi).
- `@Timeout('1.5s')` milik route adalah milik route tersebut. Job mendapatkan timeout 2 detik dari preset.
- Buat kebijakan sekali saja, misalnya di constructor, bukan pada setiap pemanggilan. Untuk opsi yang bukan preset, gunakan `resilience.create(options, name)`.

Mengapa tidak meletakkan `@Retry()` pada `repricePendingOrders()`? Decorator resilience adalah metadata yang dibaca oleh interceptor global, dan interceptor hanya berjalan di sekitar entrypoint. Pada method provider, decorator tidak akan melakukan apa pun, sehingga bootstrap justru memberikan peringatan:

```bash
WARN [ResilienceModule] Resilience decorators on RepricingService.repricePendingOrders() have no effect: RepricingService is not a controller, resolver or gateway. They apply to entrypoints only. Inside services, use a policy object (ResilienceService.preset() or create(), or new RetryPolicy() etc.).
```

Ini adalah pilihan yang disengaja, karena tiga alasan:

- Membungkus method provider sembarangan akan melewatkan instance request-scoped dan transient, yang dibuat Nest setelah bootstrap.
- Retry yang tersembunyi jauh di dalam service akan berlipat ganda. Sebuah route yang melakukan 3 percobaan, memanggil service yang melakukan 3 percobaan, memanggil SDK yang melakukan 3 percobaan, mengirimkan hingga 27 request ke dependensi yang sudah kesulitan.
- Objek kebijakan terlihat jelas di tempat pemanggilan, sehingga Anda dapat melihat apa yang dilakukannya.

> info **Petunjuk** Entrypoint tanpa decorator tetap memetakan error resilience. Jika sebuah service melempar `CircuitOpenError` di dalam route biasa, klien menerima `503` dengan `Retry-After`. Tetapkan `mapErrors: false` pada opsi module untuk menonaktifkan hal ini.

#### Transport lainnya

Decorator yang sama bekerja pada handler microservice. Service gudang meminta kuotasi melalui TCP ketika mengemas ulang pesanan:

```typescript
@@filename(shipping/shipping.handlers)
import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { Resilience, Retry, Signal } from '@nestjs/resilience';
import { ShippingService } from './shipping.service.js';

@Controller()
export class ShippingHandlers {
  constructor(private readonly shippingService: ShippingService) {}

  @MessagePattern('shipping.quotes')
  @Resilience('carrier')
  @Retry({ attempts: 3 })
  getQuotes(@Payload() data: { orderId: string }, @Signal() signal: AbortSignal) {
    return this.shippingService.getQuotes(data.orderId, signal);
  }
}
```

Tambahkan `ShippingHandlers` ke dalam `controllers` dari `ShippingModule`.

Sebuah pesan tidak memiliki `GET` atau `POST` untuk menentukan apakah aman diulang, jadi pada handler pesan, event, dan WebSocket, hanya `@Retry()` pada handler itu sendiri yang mengaktifkan retry. Retry dari preset, atau `@Retry()` tingkat class tanpa `idempotent: true`, tidak berlaku di sana secara otomatis, sehingga penggunaan ulang preset `carrier` tidak dapat diam-diam menjalankan ulang handler dengan efek samping. Di sini `@Retry()` pada handler melakukan opt-in, dan `attempts: 3` menaikkan 2 percobaan dari preset menjadi 3. Gunakan hanya pada handler yang aman untuk dijalankan dua kali. Error mencapai pemanggil sebagai `RpcException` dengan payload terstruktur:

```json
{ "status": "error", "code": "CIRCUIT_OPEN", "statusCode": 503, "message": "Service temporarily unavailable", "retryAfter": 30 }
```

Timeout memiliki `"code": "TIMEOUT"` dan `"statusCode": 504`, tanpa `retryAfter`. Dalam aplikasi hybrid, hubungkan microservice dengan `inheritAppConfig: true`, atau interceptor global tidak akan mencapai handler-nya (lihat [Aplikasi hybrid](/faq/hybrid-application#berbagi-konfigurasi)):

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { Transport, type MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.connectMicroservice<MicroserviceOptions>(
    { transport: Transport.TCP, options: { port: 3001 } },
    { inheritAppConfig: true },
  );
  await app.startAllMicroservices();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Resolver GraphQL bekerja dengan cara yang sama. Jika aplikasi Anda melayani GraphQL, tambahkan resolver ke dalam providers dari `ShippingModule`:

```typescript
@@filename(shipping/shipping.resolver)
import { Args, Field, Float, Int, ObjectType, Query, Resolver } from '@nestjs/graphql';
import { Resilience, Signal, Timeout } from '@nestjs/resilience';
import { ShippingService } from './shipping.service.js';

@ObjectType('ShippingQuote')
export class ShippingQuoteModel {
  @Field() service: string;
  @Field(() => Float) price: number;
  @Field(() => Int) estimatedDays: number;
}

@Resolver(() => ShippingQuoteModel)
export class ShippingResolver {
  constructor(private readonly shippingService: ShippingService) {}

  @Query(() => [ShippingQuoteModel], { nullable: true })
  @Resilience('carrier')
  @Timeout('1.5s')
  shippingQuotes(@Args('orderId') orderId: string, @Signal() signal: AbortSignal) {
    return this.shippingService.getQuotes(orderId, signal);
  }
}
```

Query akan di-retry, sementara mutation memerlukan `idempotent: true`, sama seperti request `POST`. Kegagalan hanya menggagalkan field-nya sendiri. Response tetap memiliki status 200, dan error membawa kode di dalam `extensions`:

```graphql
{ shippingQuotes(orderId: "1001") { service price } }
```

```json
{
  "errors": [
    {
      "message": "The operation timed out",
      "locations": [{ "line": 1, "column": 3 }],
      "path": ["shippingQuotes"],
      "extensions": { "code": "TIMEOUT", "httpStatus": 504 }
    }
  ],
  "data": { "shippingQuotes": null }
}
```

Breaker yang terbuka melaporkan `"code": "CIRCUIT_OPEN"`, `"httpStatus": 503`, dan `"retryAfter"` dalam detik. Package ini menetapkan `httpStatus` alih-alih `extensions.http` milik Apollo, karena Apollo akan menerapkan `extensions.http` ke seluruh response, padahal hanya satu field yang gagal.

#### Mengamati transisi breaker

Setiap kebijakan memancarkan event bertipe: `retry`, `timeout`, `circuit-open`, `circuit-half-open`, `circuit-closed`, `circuit-rejected`, `bulkhead-rejected`, `rate-limited` dan `fallback`. Setiap event membawa nama `policy`, dan `source`-nya jika ada: entrypoint (seperti `ShippingController.getQuotes`) atau label yang diteruskan ke `execute()`. Inject `ResilienceEvents` untuk mendapatkannya: `events$` miliknya adalah stream RxJS dari setiap event dari kebijakan aplikasi ini. Log event yang perlu dilihat seseorang:

```typescript
@@filename(resilience.logger)
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ResilienceEvents } from '@nestjs/resilience';

@Injectable()
export class ResilienceLogger implements OnModuleInit {
  private readonly logger = new Logger('Resilience');

  constructor(private readonly resilienceEvents: ResilienceEvents) {}

  onModuleInit() {
    this.resilienceEvents.events$.subscribe((event) => {
      switch (event.type) {
        case 'circuit-open':
        case 'circuit-half-open':
        case 'circuit-closed':
          this.logger.warn(`Circuit "${event.policy}" went from ${event.from} to ${event.to}`);
          break;
        case 'bulkhead-rejected':
          this.logger.warn(`${event.source} is at capacity (${event.active} running, ${event.queued} queued)`);
          break;
        case 'fallback':
          this.logger.log(`${event.source} answered with its fallback`);
          break;
      }
    });
  }
}
```

Tambahkan `ResilienceLogger` ke array `providers` pada `AppModule`.

Setiap kebijakan juga memublikasikan setiap event pada [diagnostics channel](https://nodejs.org/api/diagnostics_channel.html) miliknya sendiri, seperti `nestjs:resilience:timeout` atau `nestjs:resilience:circuit-open`, termasuk kebijakan yang dibuat tanpa module. Alat metrik dan tracing dapat berlangganan tanpa dependensi apa pun pada package ini. `ResilienceTimeoutEvent` adalah tipe pesan untuk satu channel, dan `ResilienceEvent` adalah union dari semuanya:

```typescript
import { subscribe } from 'node:diagnostics_channel';
import type { ResilienceTimeoutEvent } from '@nestjs/resilience';

const timeouts = new Map<string, number>();

subscribe('nestjs:resilience:timeout', (message) => {
  const { policy } = message as ResilienceTimeoutEvent;
  timeouts.set(policy, (timeouts.get(policy) ?? 0) + 1);
});
```

[NestJS Observe](/observability/overview#apa-yang-ditawarkannya) sudah membaca HTTP keluar dari diagnostics channel Node (lihat [Query database dan HTTP keluar](/observability/sdk#query-basis-data-dan-http-keluar)). Saat ini ia belum berlangganan channel `nestjs:resilience`. Begitu ia melakukannya, ia dapat melampirkan retry dan timeout ke span request, membuat grafik status breaker per nama, dan memberi peringatan atas penolakan bulkhead, tanpa ada kode di kedua package yang saling bergantung.

#### Mencobanya

Jalankan aplikasi dengan `CARRIER_URL` mengarah ke stub kurir yang Anda kontrol, seperti mock server atau beberapa baris `node:http`. Selama kurir merespons, checkout mendapatkan kutipan harga langsung:

```bash
$ curl "localhost:3000/shipping/quotes?orderId=1001"
[{"service":"ground","price":6.9,"estimatedDays":4},{"service":"express","price":14.5,"estimatedDays":1}]
```

Sekarang buat stub menggantung. Request yang sama merespons `504` setelah sekitar 3 detik, dan stub melihat kedua request-nya dibatalkan:

```bash
$ curl "localhost:3000/shipping/quotes?orderId=1001"
{"statusCode":504,"error":"Gateway Timeout","message":"The operation timed out","code":"TIMEOUT"}
```

Terus kirimkan request tersebut. Setiap request mencatat dua percobaan yang gagal. Pada request lambat kelima, breaker memiliki 10 panggilan di jendelanya dan 9 di antaranya gagal. Breaker terbuka, percobaan kedua dari request ditolak, dan fallback merespons. Aplikasi mencatat log:

```bash
WARN [Resilience] Circuit "carrier" went from closed to open
LOG [Resilience] ShippingController.getQuotes answered with its fallback
```

Mulai sekarang, pemesanan pengiriman gagal cepat tanpa memanggil kurir:

```bash
$ curl -i -X POST localhost:3000/shipping/shipments \
    -H "Content-Type: application/json" \
    -H "Idempotency-Key: 5f1c2a9e-shipment-1001" \
    -d '{"orderId":"1001"}'
HTTP/1.1 503 Service Unavailable
Retry-After: 30

{"statusCode":503,"error":"Service Unavailable","message":"Service temporarily unavailable","code":"CIRCUIT_OPEN"}
```

Sementara itu, kutipan harga langsung merespons dengan tarif tetap:

```bash
$ curl "localhost:3000/shipping/quotes?orderId=1002"
[{"service":"flat-rate","price":4.99,"estimatedDays":5}]
```

Biarkan stub merespons lagi dan tunggu 30 detik. Request kutipan harga berikutnya adalah probe. Karena berhasil, breaker menutup dan checkout kembali menampilkan kutipan harga langsung:

```bash
WARN [Resilience] Circuit "carrier" went from open to half-open
WARN [Resilience] Circuit "carrier" went from half-open to closed
```

Mengulangi pemesanan dengan `Idempotency-Key` yang sama sekarang membuat pengiriman dan mengembalikan `201`. Status 503 sebelumnya telah melepaskan key tersebut.

#### Pengujian

Perilaku ketahanan layak diuji, tetapi bukan dengan menunggu 30 detik untuk sebuah breaker. Ganti `CarrierClient` dengan tiruan, dan gunakan fake timers dari Vitest untuk jam. Tiru hanya `setTimeout`, `clearTimeout` dan `Date`, sehingga server HTTP dan supertest tetap bekerja dengan I/O nyata:

```typescript
@@filename(test/shipping.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { ResilienceService } from '@nestjs/resilience';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { CarrierClient } from '../src/shipping/carrier.client.js';

const liveQuotes = [{ service: 'ground', price: 6.9, estimatedDays: 4 }];

/** A carrier call that only ends when its signal aborts. */
const hang = (_order: unknown, signal: AbortSignal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

describe('Shipping quotes', () => {
  let app: INestApplication;
  const carrier = { getQuotes: vi.fn(), createShipment: vi.fn() };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CarrierClient)
      .useValue(carrier)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    // Fake only timers and Date: the HTTP server and supertest keep real I/O.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.resetAllMocks();
    await app.close();
  });

  it('answers 504 and cancels the carrier call when the carrier hangs', async () => {
    carrier.getQuotes.mockImplementation(hang);

    // .then() sends the request now; the clock only moves when we advance it.
    const response = request(app.getHttpServer())
      .get('/shipping/quotes?orderId=1001')
      .then((res) => res);
    await vi.waitFor(() => expect(carrier.getQuotes).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(5_000); // two attempts of 1.5 s, plus backoff

    expect((await response).status).toBe(504);
    expect(carrier.getQuotes).toHaveBeenCalledTimes(2);
    const [, signal] = carrier.getQuotes.mock.calls[0];
    expect(signal.aborted).toBe(true);
  });

  it('serves flat rates while the breaker is open, then recovers', async () => {
    carrier.getQuotes.mockResolvedValue(liveQuotes);
    const breaker = app.get(ResilienceService).circuitBreaker('carrier');
    breaker.trip();

    const fallback = await request(app.getHttpServer()).get('/shipping/quotes?orderId=1001');
    expect(fallback.body).toEqual([
      { service: 'flat-rate', price: 4.99, estimatedDays: 5 },
    ]);
    expect(carrier.getQuotes).not.toHaveBeenCalled();

    vi.advanceTimersByTime(30_000); // openDuration: the next call is a probe
    const live = await request(app.getHttpServer()).get('/shipping/quotes?orderId=1001');
    expect(live.body).toEqual(liveQuotes);
    expect(breaker.state).toBe('closed');
  });
});
```

Beberapa hal membuat ini bekerja:

- `vi.waitFor()` menunggu hingga request benar-benar mencapai kurir. Baru pada saat itulah ada timer yang bisa dimajukan. Dengan fake timers aktif, `vi.waitFor()` juga memajukan jam sebesar interval polling-nya (50 ms), yang masih jauh di dalam anggaran 1,5 detik.
- `vi.advanceTimersByTimeAsync()` memicu timeout dan backoff secara berurutan, dan membiarkan promise di antaranya selesai.
- `trip()` membuka breaker secara langsung, sehingga Anda tidak perlu menghasilkan sepuluh kegagalan untuk menguji status terbuka. Karena breaker memeriksa `openDuration` terhadap `Date` pada panggilan berikutnya, memajukan jam tiruan sudah cukup untuk menjadikan panggilan tersebut sebagai probe.
- Breaker, bulkhead, dan batas laju keluar dimiliki oleh aplikasi yang membuatnya, sehingga setiap aplikasi pengujian dimulai dengan status bersih.
- Untuk menguji dengan pengaturan berbeda, seperti `openDuration` yang lebih pendek, override opsi module dengan `overrideProvider(RESILIENCE_MODULE_OPTIONS)`.

Lihat [Pengujian end-to-end](/fundamentals/testing#end-to-end-testing) untuk dasar-dasar pengujian.

#### Daftar periksa produksi

- **Anggarkan waktu dari ujung ke ujung.** Waktu per percobaan dikali jumlah percobaan, ditambah backoff, harus muat di dalam timeout client dan load balancer Anda. Untuk route kutipan harga, jumlahnya sekitar 3,2 detik.
- **Retry hanya yang aman.** Atur `idempotent: true` hanya jika eksekusi kedua dalam request yang sama tidak berbahaya. Pasangkan dengan `@Idempotent()` untuk menangani retry dari client.
- **Teruskan signal ke setiap panggilan I/O.** Tanpanya, pekerjaan yang sudah timeout akan terus berjalan di latar belakang, tidak terlihat oleh bulkhead yang menerimanya.
- **Lakukan retry di satu lapisan.** Lakukan retry di entrypoint atau di kebijakan layanan, bukan keduanya, dan matikan retry di SDK dan HTTP client di bawahnya.
- **Sesuaikan setiap breaker dengan dependensinya.** Buat `minimumCalls` cukup tinggi sehingga dua error di malam hari tidak membukanya, atur `openDuration` mendekati berapa lama dependensi biasanya pulih, dan gunakan `recordIf` untuk mengecualikan error yang bukan merupakan gangguan.
- **Berikan setiap breaker sebuah timeout.** Breaker hanya belajar dari panggilan yang selesai. Panggilan yang menggantung tidak pernah dihitung, dan probe yang menggantung membuat breaker half-open terus menolak semua yang lain.
- **Ingat bahwa status berlaku per proses.** Dengan beberapa instance, masing-masing memiliki breaker, bulkhead, dan batas laju keluarnya sendiri, dan restart memulainya dari awal. Setiap breaker terbuka sendiri-sendiri, batas bulkhead berlaku per instance, dan batas laju keluar mengizinkan `limit` panggilan per instance.
- **Jaga fallback tetap ringan dan independen.** Fallback tidak boleh pernah memanggil dependensi yang digantikannya.
- **Berikan peringatan saat transisi.** Breaker yang terbuka dan bulkhead yang menolak request adalah sinyal yang perlu ditindaklanjuti segera.
- **Daftarkan store idempotensi.** Tanpanya, `@Idempotent()` menyimpan catatannya di memori masing-masing proses, hilang setiap restart atau deploy, dan produksi akan menolak untuk berjalan. Lihat [Simpan key di PostgreSQL](/reliability/idempotency#simpan-key-di-postgresql) dalam tutorial idempotensi.
- **Hubungkan module dengan benar.** Impor `ResilienceModule` satu kali, di module root, dan `IdempotencyModule` sebelumnya. Gunakan `inheritAppConfig: true` untuk aplikasi hibrida.
- **Patuhi Retry-After di client Anda.** Ini memberi tahu mereka kapan mencoba lagi dapat berhasil.

#### Referensi

##### Opsi module

`ResilienceModule.forRoot()` menerima opsi berikut. `forRootAsync()` membangun objek yang sama dari factory, class yang mengimplementasikan `ResilienceOptionsFactory`, atau provider yang sudah ada.

| Opsi | Tipe | Default | Deskripsi |
| --- | --- | --- | --- |
| `defaults` | `ResilienceDefaults` | tidak ada | Nilai default field untuk `retry`, `timeout`, `circuitBreaker` dan `bulkhead`. Nilai ini mengisi tahap yang diaktifkan oleh decorator atau preset, dan tidak pernah mengaktifkan suatu tahap. Lihat [Mendaftarkan module](/reliability/resilience#daftarkan-module). |
| `presets` | `Record<string, ResiliencePreset>` | tidak ada | Kumpulan tahap bernama: `retry`, `timeout`, `circuitBreaker`, `bulkhead`, `outboundRateLimit` dan `fallback`. Breaker, bulkhead, dan batas laju keluar milik preset dibagikan dengan nama preset tersebut. |
| `mapErrors` | `boolean` | `true` | Mengubah error ketahanan yang dilempar oleh handler mana pun, dengan atau tanpa decorator, menjadi error transport, seperti tercantum di bawah bagian Error. |
| `isGlobal` | `boolean` | `true` | Mendaftarkan module secara global. Daftarkan satu kali, di module root. |

Setiap opsi bernilai waktu menerima milidetik atau string seperti `'200ms'`, `'2s'` atau `'15m'`. Injection token untuk opsi tersebut adalah `RESILIENCE_MODULE_OPTIONS`.

##### Decorator

Setiap decorator berfungsi pada handler atau pada class, kecuali `@Signal()`, yang merupakan decorator parameter.

| Decorator | Opsi (default) |
| --- | --- |
| `@Retry(options)` | `attempts` (3, termasuk yang pertama; `Infinity` melakukan retry hingga signal dibatalkan), `backoff`, `retryIf(error, attempt)` (setiap error kecuali error client), `idempotent` (lihat [Melakukan retry POST dengan aman](/reliability/resilience#ulangi-retry-post-secara-aman)). `@Retry(5)` mengatur `attempts`, dan `@Retry(false)` mematikan retry yang diwariskan. |
| `backoff` (dari `@Retry()`) | `delay` (`'200ms'`), `factor` (2), `maxDelay` (`'30s'`), `jitter`: `'full'`, `'equal'` atau `'none'` (`'full'`, atau `'none'` ketika `factor` adalah 1). Atau sebuah fungsi dari percobaan yang gagal dan error-nya yang mengembalikan durasi. |
| `@Timeout(duration)` | Anggaran per percobaan. Tanpa argumen, menggunakan timeout preset atau class, lalu `defaults.timeout`. |
| `@CircuitBreaker(options)` | `name`, `failureRateThreshold` (50, persentase), `minimumCalls` (10), `slidingWindow` (20 panggilan terakhir: `type` adalah `'count'` atau `'time'`, dengan sebuah `size`), `openDuration` (`'30s'`), `halfOpenMaxCalls` (1), `recordIf(error)` (setiap error kecuali error client). Sebuah string adalah nama breaker. Lihat [Gagal cepat dengan circuit breaker](/reliability/resilience#gagal-cepat-dengan-circuit-breaker). |
| `@Bulkhead(options)` | `name`, `maxConcurrent` (10), `maxQueue` (0), `queueTimeout` (tanpa batas). Sebuah string adalah nama bulkhead. Lihat [Membatasi ekspor CSV konkuren dengan bulkhead](/reliability/resilience#batasi-ekspor-csv-konkuren-dengan-bulkhead). |
| `@Fallback(method, options)` | Nama method pada class yang sama, atau sebuah fungsi, yang dipanggil dengan error dan `ExecutionContext`. `handleIf(error)` (setiap error kecuali error client). |
| `@Resilience(preset)` | Menerapkan preset dari `presets`, tahap demi tahap. |
| `@Signal()` | `AbortSignal` dari percobaan saat ini. |

`outboundRateLimit` milik preset menerima `limit` (panggilan per `interval`), `interval` dan `maxWait` (0: langsung tolak).

`ResilienceService` menyediakan `preset(name)`, `create(options, name)`, `circuitBreaker(name)`, `bulkhead(name)`, `circuitBreakers()` dan `bulkheads()`. Lihat [Menggunakan kebijakan yang sama di dalam service](/reliability/resilience#gunakan-kebijakan-yang-sama-di-dalam-service).

##### Event

Setiap event dipublikasikan pada `ResilienceEvents.events$` dan pada diagnostics channel `nestjs:resilience:<type>`. Setiap payload memiliki `type`, `policy` dan, jika ada, `source` (lihat [Mengamati transisi breaker](/reliability/resilience#mengamati-transisi-breaker)).

| Tipe | Tipe payload | Field lain |
| --- | --- | --- |
| `retry` | `ResilienceRetryEvent` | `attempt` (yang gagal, berbasis 1), `delayMs` (jeda sebelum percobaan berikutnya), `error` |
| `timeout` | `ResilienceTimeoutEvent` | `timeoutMs` |
| `circuit-open` | `ResilienceCircuitOpenEvent` | `from`, `to` |
| `circuit-half-open` | `ResilienceCircuitHalfOpenEvent` | `from`, `to` |
| `circuit-closed` | `ResilienceCircuitClosedEvent` | `from`, `to` |
| `circuit-rejected` | `ResilienceCircuitRejectedEvent` | `retryAfterMs` |
| `bulkhead-rejected` | `ResilienceBulkheadRejectedEvent` | `reason` (`'full'` atau `'queue-timeout'`), `active`, `queued` |
| `rate-limited` | `ResilienceRateLimitedEvent` | `retryAfterMs` |
| `fallback` | `ResilienceFallbackEvent` | `error` |

Status breaker (`from` dan `to`) adalah `'closed'`, `'open'` atau `'half-open'`. `ResilienceEvent` adalah union dari semua tipe payload.

##### Error

Semua error memperluas `ResilienceError`, yang memiliki `code` dan nama `policy`.

| Error | Kode | HTTP | Pesan yang dikirim ke client | Field |
| --- | --- | --- | --- | --- |
| `ResilienceTimeoutError` | `TIMEOUT` | 504 | The operation timed out | `timeoutMs` |
| `CircuitOpenError` | `CIRCUIT_OPEN` | 503, dengan `Retry-After` | Service temporarily unavailable | `retryAfterMs` |
| `BulkheadFullError` | `BULKHEAD_FULL` | 503 | Server is at capacity | `reason` |
| `OutboundRateLimitError` | `RATE_LIMITED` | 503, dengan `Retry-After` | Rate limit of a dependency exceeded | `retryAfterMs` |

Pada handler microservice dan WebSocket, error berupa `RpcException` atau `WsException` yang payload-nya memiliki `status`, `code`, `statusCode`, `message` dan, untuk penolakan yang mengetahuinya, `retryAfter` dalam detik. Pada GraphQL, error milik field memiliki `code`, `httpStatus` dan `retryAfter` di dalam `extensions` (lihat [Transport lain](/reliability/resilience#transport-lainnya)).
