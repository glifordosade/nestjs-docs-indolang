### Ringkasan

Selain arsitektur aplikasi tradisional (terkadang disebut monolitik), Nest secara native mendukung gaya pengembangan arsitektur microservice. Sebagian besar konsep yang dibahas di bagian lain dokumentasi ini, seperti dependency injection, decorator, exception filter, pipe, guard, dan interceptor, juga berlaku sama untuk microservice. Sedapat mungkin, Nest mengabstraksikan detail implementasi sehingga komponen yang sama dapat berjalan di platform berbasis HTTP, WebSockets, dan microservice. Bagian ini membahas aspek-aspek Nest yang khusus untuk microservice.

Di Nest, microservice pada dasarnya adalah aplikasi yang menggunakan lapisan **transport** yang berbeda dari HTTP.

> info **Petunjuk** Untuk dua layanan lengkap yang berkomunikasi melalui RabbitMQ, lengkap dengan event, request-response, percobaan ulang (retry), dead-letter queue, dan pesan yang bertahan saat terjadi crash, ikuti [Membangun microservice di Node.js dengan RabbitMQ](/tutorials/microservices-rabbitmq).

<figure><img class="illustrative-image" src="/assets/Microservices_1.png" /></figure>

Nest mendukung beberapa implementasi lapisan transport bawaan, yang disebut **transporter**, yang bertanggung jawab mengirimkan pesan antar instance microservice yang berbeda. Sebagian besar transporter secara native mendukung gaya pesan **request-response** maupun **berbasis event**. Nest mengabstraksikan detail implementasi setiap transporter di balik interface kanonis untuk kedua gaya tersebut. Hal ini memungkinkan Anda berpindah dari satu lapisan transport ke lapisan transport lain (misalnya, untuk memanfaatkan fitur keandalan atau performa dari lapisan transport tertentu) tanpa mengubah kode aplikasi Anda.

#### Instalasi

Untuk mulai membangun microservice, instal terlebih dahulu package yang diperlukan:

```bash
$ npm i --save @nestjs/microservices
```

#### Memulai

Untuk membuat instance microservice, gunakan method `createMicroservice()` dari class `NestFactory`:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { Transport, MicroserviceOptions } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    {
      transport: Transport.TCP,
    },
  );
  await app.listen();
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { Transport } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice(AppModule, {
    transport: Transport.TCP,
  });
  await app.listen();
}
await bootstrap();
```

> info **Petunjuk** Microservice menggunakan lapisan transport **TCP** secara default.

Argumen kedua dari method `createMicroservice()` adalah objek `options` dengan dua anggota:

<table>
  <tr>
    <td><code>transport</code></td>
    <td>Menentukan transporter (misalnya, <code>Transport.NATS</code>)</td>
  </tr>
  <tr>
    <td><code>options</code></td>
    <td>Objek opsi khusus transporter yang menentukan perilaku transporter</td>
  </tr>
</table>
<p>
  Objek <code>options</code> bersifat khusus untuk transporter yang dipilih. Transporter <strong>TCP</strong> mengekspos
  property yang dijelaskan di bawah ini. Untuk transporter lain (misalnya, Redis atau MQTT), lihat bab terkait untuk deskripsi opsi yang tersedia.
</p>
<table>
  <tr>
    <td><code>host</code></td>
    <td>Hostname koneksi (default: <code>'localhost'</code>). Mulai NestJS v12.5, nilai kosong (<code>undefined</code>, <code>null</code>, atau <code>''</code>) juga berarti <code>'localhost'</code>, sehingga server yang dihubungi oleh host lain, misalnya yang berjalan di dalam container, harus mengatur <code>'0.0.0.0'</code> atau <code>'::'</code></td>
  </tr>
  <tr>
    <td><code>port</code></td>
    <td>Port koneksi (default: <code>3000</code>)</td>
  </tr>
  <tr>
    <td><code>retryAttempts</code></td>
    <td>Jumlah percobaan server untuk mendengarkan (listen) kembali setelah ditutup secara tidak terduga (default: <code>0</code>)</td>
  </tr>
  <tr>
    <td><code>retryDelay</code></td>
    <td>Jeda antar percobaan tersebut (ms) (default: <code>0</code>)</td>
  </tr>
  <tr>
    <td><code>serializer</code></td>
    <td><a href="https://github.com/nestjs/nest/blob/master/packages/microservices/interfaces/serializer.interface.ts" target="_blank">Serializer</a> kustom untuk pesan keluar</td>
  </tr>
  <tr>
    <td><code>deserializer</code></td>
    <td><a href="https://github.com/nestjs/nest/blob/master/packages/microservices/interfaces/deserializer.interface.ts" target="_blank">Deserializer</a> kustom untuk pesan masuk</td>
  </tr>
  <tr>
    <td><code>socketClass</code></td>
    <td>Socket kustom yang mewarisi (extends) <code>TcpSocket</code> (default: <code>JsonSocket</code>)</td>
  </tr>
  <tr>
    <td><code>tlsOptions</code></td>
    <td>Opsi untuk mengonfigurasi protokol TLS (lihat <a href="/microservices/basics#tls-support">Dukungan TLS</a>)</td>
  </tr>
  <tr>
    <td><code>maxBufferSize</code></td>
    <td>Panjang maksimum satu paket, dalam karakter (default: <code>16 * 1024 * 1024</code>). Paket yang menyatakan panjang lebih besar akan ditolak sebelum ada bagiannya yang di-buffer, dan koneksi akan diputus. Mulai NestJS v12.5, batas ini berlaku untuk setiap paket, dan default-nya diturunkan dari <code>128 * 1024 * 1024</code>. Klien menerapkan <code>maxBufferSize</code> miliknya sendiri pada balasan yang diterimanya. Mulai NestJS v12.7, batas ini juga berlaku untuk paket yang dikirim: paket yang lebih panjang akan menggagalkan request, balasan, atau event miliknya sendiri, jadi naikkan batasnya di kedua sisi</td>
  </tr>
  <tr>
    <td><code>incompleteMessageTimeout</code></td>
    <td>Berapa lama (ms) peer boleh diam di tengah-tengah pengiriman paket sebelum koneksi diputus. Atur ke <code>0</code> untuk menonaktifkan (default: <code>30000</code>)</td>
  </tr>
  <tr>
    <td><code>messageReceiveTimeout</code></td>
    <td>Berapa lama (ms) peer boleh memerlukan waktu untuk mengirim satu paket, dari karakter pertama hingga terakhir, sebelum koneksi diputus. Tidak seperti <code>incompleteMessageTimeout</code>, pembacaan berikutnya tidak memperpanjangnya. Atur ke <code>0</code> untuk menonaktifkan (default: <code>300000</code>)</td>
  </tr>
  <tr>
    <td><code>maxSendBufferSize</code></td>
    <td>Jumlah maksimum byte response yang boleh diantrekan untuk peer yang tidak membacanya sebelum koneksi diputus. Atur ke <code>0</code> untuk menonaktifkan (default: 128MB)</td>
  </tr>
  <tr>
    <td><code>drainTimeout</code></td>
    <td>Berapa lama (ms) response yang diantrekan untuk peer boleh dibiarkan tanpa ada satu pun yang ditulis keluar sebelum koneksi diputus. Atur ke <code>0</code> untuk menonaktifkan (default: <code>30000</code>)</td>
  </tr>
  <tr>
    <td><code>maxConcurrentMessages</code></td>
    <td>Berapa banyak pesan dari satu peer yang boleh ditangani secara bersamaan. Suatu pesan dihitung hingga handler-nya, dan stream yang dikembalikannya, telah selesai. Pesan berikutnya menunggu, dan setelah lebih dari <code>maxBufferSize</code> karakter menunggu, pembacaan dari peer akan ditangguhkan. Jika pesan sedang menunggu dan tidak ada pesan tertunda yang selesai selama <code>drainTimeout</code>, koneksi akan diputus. Atur ke <code>0</code> untuk menonaktifkan (default: <code>1000</code>)</td>
  </tr>
  <tr>
    <td><code>gracefulShutdown</code></td>
    <td>Mengaktifkan graceful shutdown. Saat diaktifkan, penutupan server akan membiarkan koneksi yang sedang menangani request atau event tetap terbuka hingga selesai, dan tidak menerima pesan lagi darinya. Koneksi lainnya akan langsung ditutup (default: <code>false</code>)</td>
  </tr>
  <tr>
    <td><code>gracePeriod</code></td>
    <td>Waktu terlama sebelum setiap koneksi ditutup saat <code>gracefulShutdown</code> diaktifkan (ms) (default: <code>10000</code>)</td>
  </tr>
</table>

Nilai `maxBufferSize`, `incompleteMessageTimeout`, `messageReceiveTimeout`, `maxSendBufferSize`, `drainTimeout`, atau `maxConcurrentMessages` yang bukan angka, seperti `NaN` yang dihasilkan `Number()` dari variabel environment yang belum diatur, akan menggunakan nilai default-nya.

> info **Petunjuk** Berhenti berlangganan (unsubscribe) dari sebuah response tidak mengakhiri stream-nya di server, sehingga stream tersebut tetap dihitung terhadap `maxConcurrentMessages`. Jika banyak pemanggil berbagi satu klien untuk pola yang stream-nya tidak pernah berakhir, naikkan batas tersebut atau berikan klien tersendiri untuk pola tersebut.

#### Pola Pesan dan Event

Microservices mengenali baik pesan maupun event melalui **pola** (*pattern*). Sebuah pola adalah nilai biasa, misalnya objek literal atau string. Pola diserialisasi secara otomatis dan dikirim melalui jaringan bersama dengan bagian data dari sebuah pesan. Dengan cara ini, pengirim pesan dan konsumen dapat mengoordinasikan request mana yang dikonsumsi oleh handler mana.

Nest mencocokkan pola objek ke handler-nya berdasarkan kunci dan nilainya, dalam batas tetap: maksimal 5 tingkat *nesting*, 20 kunci per objek (atau item per array), kunci hingga 256 karakter, nilai string hingga 4096 karakter, dan 100 kunci di seluruh pola. Bagian dari pola yang melampaui batas ini, atau seluruh pola yang melebihi 100 kunci, diganti dengan penanda seperti `[TOO_MANY_KEYS]` sebelum dicocokkan, jadi pastikan pola handler Anda tetap berada dalam batas tersebut. Pola yang diterima sebagai teks JSON dengan panjang lebih dari 1 MiB dicocokkan sebagai string biasa, tanpa di-parse.

#### Request-response

Gaya pesan request-response berguna saat Anda perlu **bertukar** pesan antar layanan. Gaya ini memastikan bahwa layanan benar-benar telah menerima pesan, tanpa mengharuskan Anda mengimplementasikan protokol pengakuan (*acknowledgment*) secara manual. Namun, request-response tidak selalu menjadi pilihan terbaik. Misalnya, platform streaming yang menggunakan persistensi berbasis log, seperti [Kafka](https://docs.confluent.io/3.0.0/streams/) atau [NATS JetStream](https://docs.nats.io/nats-concepts/jetstream), dioptimalkan untuk serangkaian tantangan yang berbeda, lebih selaras dengan paradigma pesan event (lihat [pesan berbasis event](/microservices/basics#berbasis-event) untuk detail lebih lanjut).

Untuk mengaktifkan tipe pesan request-response, Nest membuat dua saluran logis: satu untuk mentransfer data dan satu lagi untuk menunggu response yang masuk. Untuk beberapa transport yang mendasarinya, seperti [NATS](https://nats.io/), dukungan saluran ganda ini disediakan secara bawaan (*out of the box*). Untuk yang lain, Nest mengompensasinya dengan membuat saluran terpisah secara manual, yang dapat menimbulkan sedikit *overhead*. Jika Anda tidak memerlukan gaya pesan request-response, pertimbangkan untuk menggunakan metode berbasis event sebagai gantinya.

Untuk membuat message handler berdasarkan paradigma request-response, gunakan decorator `@MessagePattern()`, yang diimpor dari package `@nestjs/microservices`. Gunakan decorator ini hanya di dalam class [controller](/controllers), karena class tersebut berfungsi sebagai titik masuk bagi aplikasi Anda. Runtime Nest mengabaikannya di dalam provider.

```typescript
@@filename(math.controller)
import { Controller } from '@nestjs/common';
import { MessagePattern } from '@nestjs/microservices';

@Controller()
export class MathController {
  @MessagePattern({ cmd: 'sum' })
  accumulate(data: number[]): number {
    return (data || []).reduce((a, b) => a + b);
  }
}
@@switch
import { Controller } from '@nestjs/common';
import { MessagePattern } from '@nestjs/microservices';

@Controller()
export class MathController {
  @MessagePattern({ cmd: 'sum' })
  accumulate(data) {
    return (data || []).reduce((a, b) => a + b);
  }
}
```

Pada kode di atas, **message handler** `accumulate()` mendengarkan pesan yang cocok dengan pola pesan `{{ '{' }} cmd: 'sum' {{ '}' }}`. Message handler menerima satu argumen, yaitu `data` yang diteruskan dari klien. Dalam kasus ini, data tersebut adalah array angka yang akan diakumulasikan.

#### Response asinkron

Message handler dapat merespons secara sinkron maupun **asinkron**, sehingga method `async` didukung.

```typescript
@@filename()
@MessagePattern({ cmd: 'sum' })
async accumulate(data: number[]): Promise<number> {
  return (data || []).reduce((a, b) => a + b);
}
@@switch
@MessagePattern({ cmd: 'sum' })
async accumulate(data) {
  return (data || []).reduce((a, b) => a + b);
}
```

Sebuah message handler juga dapat mengembalikan `Observable`, yang dalam hal ini nilai hasilnya akan di-emit hingga stream selesai.

```typescript
@@filename()
@MessagePattern({ cmd: 'sum' })
accumulate(data: number[]): Observable<number> {
  return from([1, 2, 3]);
}
@@switch
@MessagePattern({ cmd: 'sum' })
accumulate(data) {
  return from([1, 2, 3]);
}
```

Pada contoh di atas, message handler merespons **tiga kali**, satu kali untuk setiap item dalam array.

#### Berbasis event

Meskipun metode request-response bekerja dengan baik untuk bertukar pesan antar layanan, metode ini kurang cocok untuk pengiriman pesan berbasis event, di mana Anda ingin mempublikasikan **event** tanpa menunggu response. Dalam kasus seperti itu, overhead untuk memelihara dua saluran bagi request-response tidak diperlukan.

Misalnya, jika Anda ingin memberi tahu layanan lain bahwa kondisi tertentu telah terjadi di bagian sistem ini, gunakan gaya pesan berbasis event.

Untuk membuat event handler, gunakan decorator `@EventPattern()`, yang diimpor dari package `@nestjs/microservices`.

```typescript
@@filename()
@EventPattern('user_created')
async handleUserCreated(data: Record<string, unknown>) {
  // business logic
}
@@switch
@EventPattern('user_created')
async handleUserCreated(data) {
  // business logic
}
```

> info **Petunjuk** Anda dapat mendaftarkan beberapa event handler untuk **satu** pola event, dan Nest memicu semuanya secara paralel.

**Event handler** `handleUserCreated()` mendengarkan event `'user_created'`. Event handler menerima satu argumen, yaitu `data` yang diteruskan dari klien (dalam kasus ini, payload event yang dikirim melalui jaringan).

<app-banner-enterprise></app-banner-enterprise>

#### Detail request tambahan

Dalam skenario yang lebih lanjut, Anda mungkin memerlukan detail tambahan tentang request yang masuk. Misalnya, saat menggunakan NATS dengan langganan wildcard, Anda mungkin ingin mengambil subjek asli tempat produser mengirim pesan tersebut. Demikian pula, dengan Kafka, Anda mungkin perlu mengakses header pesan. Untuk melakukannya, gunakan decorator bawaan yang ditunjukkan di bawah ini:

```typescript
@@filename()
@MessagePattern('time.us.*')
getDate(@Payload() data: number[], @Ctx() context: NatsContext) {
  console.log(`Subject: ${context.getSubject()}`); // e.g. "time.us.east"
  return new Date().toLocaleTimeString(...);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('time.us.*')
getDate(data, context) {
  console.log(`Subject: ${context.getSubject()}`); // e.g. "time.us.east"
  return new Date().toLocaleTimeString(...);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()`, dan `NatsContext` diimpor dari `@nestjs/microservices`.

> info **Petunjuk** Anda juga dapat meneruskan kunci property ke decorator `@Payload()` untuk mengekstrak property tertentu dari objek payload yang masuk, misalnya `@Payload('id')`. Untuk memvalidasi payload terhadap schema, lihat [pipe microservice](/microservices/pipes).

#### Klien (class produser)

Aplikasi Nest klien dapat bertukar pesan dengan, atau mempublikasikan event ke, microservice Nest menggunakan class `ClientProxy`. Class ini menyediakan beberapa method untuk berkomunikasi dengan microservice jarak jauh, seperti `send()` (untuk pesan request-response) dan `emit()` (untuk pesan berbasis event). Anda dapat memperoleh instance dari class ini dengan cara-cara berikut.

Salah satu pendekatannya adalah mengimpor `ClientsModule`, yang mengekspos method statis `register()`. Method ini menerima array objek yang merepresentasikan transporter microservice. Setiap objek harus menyertakan property `name`, dan dapat menyertakan property `transport` (jika dihilangkan, Nest menggunakan `Transport.TCP`) serta property `options`.

Property `name` bertindak sebagai **injection token**, yang dapat Anda gunakan untuk menyuntikkan instance `ClientProxy` di mana pun diperlukan. Nilainya dapat berupa string atau simbol JavaScript apa pun, seperti yang dijelaskan dalam [provider token non-berbasis class](/fundamentals/custom-providers#non-class-based-provider-tokens).

Property `options` adalah objek dengan property yang sama seperti yang kita lihat pada method `createMicroservice()` sebelumnya.

```typescript
@Module({
  imports: [
    ClientsModule.register([
      { name: 'MATH_SERVICE', transport: Transport.TCP },
    ]),
  ],
})
```

Sebagai alternatif, gunakan method `registerAsync()` jika Anda perlu menyediakan konfigurasi atau melakukan proses asinkron lainnya selama penyiapan.

```typescript
@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        imports: [ConfigModule],
        name: 'MATH_SERVICE',
        useFactory: async (configService: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: configService.get('HOST'),
            port: configService.get('PORT'),
          },
        }),
        inject: [ConfigService],
      },
    ]),
  ],
})
```

Setelah module diimpor, gunakan decorator `@Inject()` untuk menyuntikkan instance `ClientProxy` yang dikonfigurasi untuk transporter `'MATH_SERVICE'`.

```typescript
constructor(
  @Inject('MATH_SERVICE') private client: ClientProxy,
) {}
```

> info **Petunjuk** Class `ClientsModule` dan `ClientProxy` diimpor dari package `@nestjs/microservices`.

Terkadang, Anda mungkin perlu mengambil konfigurasi transporter dari layanan lain (seperti `ConfigService`) alih-alih melakukan *hard-code* di aplikasi klien Anda. Untuk melakukannya, daftarkan [custom provider](/fundamentals/custom-providers) menggunakan class `ClientProxyFactory`. Class ini menyediakan method statis `create()` yang menerima objek opsi transporter dan mengembalikan instance `ClientProxy` yang dikustomisasi.

```typescript
@Module({
  providers: [
    {
      provide: 'MATH_SERVICE',
      useFactory: (configService: ConfigService) => {
        const mathSvcOptions = configService.getMathSvcOptions();
        return ClientProxyFactory.create(mathSvcOptions);
      },
      inject: [ConfigService],
    }
  ]
  ...
})
```

> info **Petunjuk** Class `ClientProxyFactory` diimpor dari package `@nestjs/microservices`.

Opsi lainnya adalah menggunakan property decorator `@Client()`.

```typescript
@Client({ transport: Transport.TCP })
client: ClientProxy;
```

> info **Petunjuk** Decorator `@Client()` diimpor dari package `@nestjs/microservices`.

Decorator `@Client()` bukanlah teknik yang disarankan, karena klien yang dibuat dengan cara ini lebih sulit diuji dan lebih sulit dibagikan.

`ClientProxy` bersifat **lazy**. Klien ini tidak langsung memulai koneksi. Sebaliknya, koneksi dibuat sebelum pemanggilan microservice pertama dan digunakan kembali untuk setiap pemanggilan berikutnya. Jika Anda ingin menunda proses bootstrap aplikasi hingga koneksi terbentuk, mulai koneksi secara manual menggunakan method `connect()` dari objek `ClientProxy` di dalam lifecycle hook `onApplicationBootstrap()`.

```typescript
@@filename()
async onApplicationBootstrap() {
  await this.client.connect();
}
```

Jika koneksi tidak dapat dibuat, method `connect()` akan menolak (*reject*) dengan objek error yang sesuai.

#### Mengirim pesan

`ClientProxy` mengekspos method `send()`, yang memanggil microservice dan mengembalikan `Observable` beserta response-nya.

```typescript
@@filename()
accumulate(): Observable<number> {
  const pattern = { cmd: 'sum' };
  const payload = [1, 2, 3];
  return this.client.send<number>(pattern, payload);
}
@@switch
accumulate() {
  const pattern = { cmd: 'sum' };
  const payload = [1, 2, 3];
  return this.client.send(pattern, payload);
}
```

Method `send()` menerima dua argumen, yaitu `pattern` dan `payload`. `pattern` harus cocok dengan yang didefinisikan pada decorator `@MessagePattern()`. `payload` adalah pesan yang akan dikirimkan ke microservice jarak jauh. Method ini mengembalikan **cold `Observable`**, yang berarti Anda harus melakukan subscribe secara eksplisit sebelum pesan dikirim.

#### Mempublikasikan event

Untuk mengirim event, gunakan method `emit()` dari objek `ClientProxy`. Method ini mempublikasikan event ke message broker.

```typescript
@@filename()
async publish() {
  this.client.emit<number>('user_created', new UserCreatedEvent());
}
@@switch
async publish() {
  this.client.emit('user_created', new UserCreatedEvent());
}
```

Method `emit()` menerima dua argumen, yaitu `pattern` dan `payload`. `pattern` harus cocok dengan yang didefinisikan pada decorator `@EventPattern()`, sedangkan `payload` adalah data event yang akan dikirimkan ke microservice jarak jauh. Method ini mengembalikan **hot `Observable`** (berbeda dengan cold `Observable` yang dikembalikan oleh `send()`), yang berarti proxy langsung mencoba mengirimkan event tersebut, baik Anda melakukan subscribe ke observable maupun tidak.

<app-banner-observe></app-banner-observe>

#### Request-scoping

Jika Anda berasal dari latar belakang bahasa pemrograman yang berbeda, mungkin mengejutkan bahwa di Nest, sebagian besar hal dibagikan di antara request yang masuk. Ini termasuk pool koneksi database, layanan singleton dengan state global, dan lainnya. Node.js tidak mengikuti model stateless multi-thread request/response, di mana setiap request diproses oleh thread terpisah. Akibatnya, penggunaan instance singleton **aman** bagi aplikasi Anda.

Namun, ada kasus-kasus khusus di mana masa hidup berbasis request untuk handler mungkin diinginkan, seperti caching per-request pada aplikasi GraphQL, pelacakan request, atau multi-tenancy. Pelajari cara mengontrol scope di bab [injection scopes](/fundamentals/injection-scopes).

Handler dan provider dengan request-scope dapat menyuntikkan `RequestContext` menggunakan decorator `@Inject()` yang dikombinasikan dengan token `CONTEXT`:

```typescript
import { Injectable, Scope, Inject } from '@nestjs/common';
import { CONTEXT, type RequestContext } from '@nestjs/microservices';

@Injectable({ scope: Scope.REQUEST })
export class CatsService {
  constructor(@Inject(CONTEXT) private ctx: RequestContext) {}
}
```

Ini memberikan akses ke objek `RequestContext`, yang memiliki bentuk sebagai berikut:

```typescript
export interface RequestContext<TData = any, TContext extends BaseRpcContext = any> {
  pattern: string | Record<string, any>;
  data: TData;
  context?: TContext;
  getData(): TData;
  getPattern(): string | Record<string, any>;
  getContext(): TContext;
}
```

Property `data` adalah payload pesan yang dikirim oleh produser pesan. Property `pattern` adalah pola yang digunakan untuk mengidentifikasi handler bagi pesan yang masuk. Property `context` menyimpan objek konteks khusus transporter (misalnya `NatsContext`), objek yang sama yang disuntikkan oleh decorator `@Ctx()`.

#### Pembaruan status instance

Untuk mendapatkan pembaruan real-time mengenai koneksi dan status dari instance driver yang mendasarinya, lakukan subscribe ke stream `status`. Stream ini menyediakan pembaruan status khusus untuk driver yang dipilih. Misalnya, dengan transporter TCP (default), stream `status` memancarkan event `connected` dan `disconnected`.

```typescript
this.client.status.subscribe((status: TcpStatus) => {
  console.log(status);
});
```

> info **Petunjuk** Tipe `TcpStatus` diimpor dari package `@nestjs/microservices`.

Demikian pula, Anda dapat melakukan subscribe ke stream `status` server untuk menerima notifikasi mengenai status server.

```typescript
const server = app.connectMicroservice<MicroserviceOptions>(...);
server.status.subscribe((status: TcpStatus) => {
  console.log(status);
});
```

#### Mendengarkan event internal

Dalam beberapa kasus, Anda mungkin ingin mendengarkan event internal yang dipancarkan oleh microservice. Misalnya, Anda dapat mendengarkan event `error` untuk memicu operasi tambahan ketika terjadi kesalahan. Untuk melakukannya, gunakan method `on()`:

```typescript
this.client.on('error', (err) => {
  console.error(err);
});
```

Demikian pula, Anda dapat mendengarkan event internal server:

```typescript
server.on<TcpEvents>('error', (err) => {
  console.error(err);
});
```

> info **Petunjuk** Tipe `TcpEvents` diimpor dari package `@nestjs/microservices`.

Dengan transporter TCP, mulai dari NestJS v12.1.1, listener yang didaftarkan dengan method `on()` milik klien tetap terdaftar hingga Anda memanggil `close()`, sehingga listener tersebut juga terpasang pada socket baru yang dibuka klien pada pemanggilan `send()` atau `emit()` berikutnya setelah koneksi ditutup. Pendaftaran tidak dideduplikasi, jadi daftarkan setiap listener sekali saja alih-alih mendaftarkannya kembali dari callback-nya atau setelah setiap sambungan ulang.

#### Akses driver di baliknya

Untuk kasus penggunaan yang lebih lanjut, Anda mungkin perlu mengakses instance driver di baliknya, misalnya untuk menutup koneksi secara manual atau menggunakan method khusus driver. Namun, dalam sebagian besar kasus, Anda **seharusnya tidak perlu** mengakses driver secara langsung.

Untuk melakukannya, gunakan method `unwrap()`, yang mengembalikan instance driver di baliknya. Parameter tipe generik menentukan tipe instance driver yang Anda harapkan.

```typescript
const netSocket = this.client.unwrap<Socket>();
```

Di sini, `Socket` adalah tipe yang diimpor dari module `net`.

Demikian pula, Anda dapat mengakses instance driver di balik server:

```typescript
const netServer = server.unwrap<Server>();
```

Jika Anda hanya perlu menghentikan listener transport (menutup port atau koneksinya) tanpa menjalankan lifecycle hook shutdown aplikasi, misalnya pada aplikasi hibrida, panggil `getTransportServer()` pada instance microservice:

```typescript
await server.getTransportServer().close();
```

`getTransportServer()` mengembalikan server transport Nest sebagai `ITransportServer` (dari `@nestjs/common`, yang mengekspos `listen()` dan `close()`), bukan driver di baliknya yang dikembalikan oleh `unwrap()`.

#### Menangani timeout

Dalam sistem terdistribusi, microservice terkadang mati atau tidak tersedia. Untuk menghindari penantian tanpa batas, terapkan timeout pada pemanggilan microservice Anda dengan operator `timeout` dari [RxJS](https://rxjs.dev). Jika microservice tidak merespons dalam waktu yang ditentukan, sebuah error akan dilempar, yang dapat Anda tangkap dan tangani sebagaimana mestinya.

Terapkan operator `timeout` di dalam pipe:

```typescript
@@filename()
this.client
  .send<TResult, TInput>(pattern, data)
  .pipe(timeout(5000));
@@switch
this.client
  .send(pattern, data)
  .pipe(timeout(5000));
```

> info **Petunjuk** Operator `timeout` diimpor dari package `rxjs/operators`.

Jika microservice tidak merespons dalam 5 detik, `Observable` akan menghasilkan error dengan `TimeoutError`.

#### Mengirim metadata bersama setiap pesan

Untuk melampirkan nilai yang bukan bagian dari payload (correlation id, tenant, atau locale) ke setiap request dan event keluar, daftarkan sebuah hook pada klien dengan `setOnDispatchHook()`. Hook tersebut menerima setiap paket tepat sebelum dikirim ke transport dan dapat menetapkan `packet.metadata`, yaitu sebuah record berisi nilai string:

```typescript
client.setOnDispatchHook((packet) => {
  packet.metadata = { 'x-correlation-id': getCorrelationId() };
});
```

Jangan mengganti `pattern` atau `data` di dalam hook. Di sisi penerima, baca nilainya menggunakan `getMetadata()` dari konteks transport (`TcpContext`, `RedisContext`, `NatsContext`, `RmqContext`, `MqttContext`, atau `KafkaContext`):

```typescript
@MessagePattern('orders.create')
create(@Payload() data: CreateOrderDto, @Ctx() context: NatsContext) {
  const correlationId = context.getMetadata()?.['x-correlation-id'];
}
```

TCP dan Redis membawa metadata di dalam paket. NATS, Kafka, RabbitMQ, MQTT 5, dan gRPC membawanya sebagai header pesan (gRPC: call metadata) dengan nama yang diberikan pada hook, dan tidak pernah di dalam payload. Header yang ditetapkan langsung pada record, misalnya dengan `NatsRecordBuilder`, `RmqRecordBuilder`, atau `MqttRecordBuilder`, akan mengungguli entri metadata dengan nama yang sama. MQTT 3 tidak memiliki kanal header, sehingga metadata tidak dikirim melaluinya.

> info **Petunjuk** Pada NATS, Kafka, dan RabbitMQ, `getMetadata()` hanya mengembalikan header dengan satu nilai string, dan pada MQTT hanya user property dengan satu nilai. Baca yang lainnya menggunakan `getHeaders()` (NATS), `getMessage()` (Kafka, RabbitMQ), atau `getPacket()` (MQTT).

#### Melacak request lintas layanan

Timeout memberi tahu Anda bahwa suatu pemanggilan gagal kembali tepat waktu. Timeout tidak memberi tahu Anda *di mana* waktu tersebut habis, dan dalam sistem dengan lima layanan yang berkomunikasi melalui TCP, NATS, dan Kafka, itulah pertanyaan yang paling penting. Sebuah request gateway yang memakan waktu 3 detik mungkin menghabiskan 2,9 detik di antaranya pada layanan downstream yang tidak dicurigai siapa pun, sementara log masing-masing layanan menunjukkan semuanya tampak baik-baik saja.

Solusi yang umum adalah menyebarkan correlation ID secara manual melalui setiap transport, lalu menyatukan kembali linimasanya setelah kejadian. [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') melakukan penyatuan tersebut untuk Anda. Instrumentasi setiap layanan dengan SDK `@nestjs/observe` dan teruskan trace ID melalui kanal apa pun yang sudah dimiliki transport (header Kafka, header NATS, atau field pada payload TCP), maka dashboard akan menyusun kembali satu tampilan waterfall yang mencakup setiap layanan yang berpartisipasi:

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/service-flow.webp" alt="Trace correlation across services" /></figure>

Dari sana, timeout tidak lagi menjadi misteri. Anda dapat melihat `send()` milik gateway sedang menunggu, consumer mengambil pesan (serta berapa lama pesan tersebut menunggu sebelumnya), query di dalam handler yang berjalan lama, dan error yang akhirnya dilempar beserta baris sumbernya, semuanya pada satu penunjuk waktu yang sama. Message handler dan event handler diinstrumentasi secara otomatis, sehingga handler `@MessagePattern()` dan `@EventPattern()` muncul sebagai operasi tanpa perlu memasang span secara manual.

Meneruskan trace ID adalah satu-satunya bagian yang memerlukan kode aplikasi, karena hanya Anda yang tahu kanal mana yang dibiarkan kosong oleh transport Anda. Lihat [Pelacakan terdistribusi](/observability/distributed-tracing) untuk pola pada tiap transport, serta bab [Observabilitas](/observability/overview) untuk memulai penyiapannya.

#### Dukungan TLS

Saat berkomunikasi di luar jaringan privat, enkripsi lalu lintasnya. Transporter TCP memiliki dukungan bawaan untuk TLS, berdasarkan module [TLS](https://nodejs.org/api/tls.html) milik Node, yang memungkinkan Anda mengenkripsi komunikasi antara microservice dan kliennya.

Untuk mengaktifkan TLS pada server TCP, Anda memerlukan private key dan sertifikat dalam format PEM. Tambahkan keduanya ke opsi server menggunakan property `tlsOptions`:

```typescript
import * as fs from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';

async function bootstrap() {
  const key = fs.readFileSync('<pathToKeyFile>', 'utf8').toString();
  const cert = fs.readFileSync('<pathToCertFile>', 'utf8').toString();

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    AppModule,
    {
      transport: Transport.TCP,
      options: {
        tlsOptions: {
          key,
          cert,
        },
      },
    },
  );

  await app.listen();
}
await bootstrap();
```

Agar klien dapat berkomunikasi secara aman melalui TLS, definisikan juga objek `tlsOptions`, kali ini dengan sertifikat CA, yaitu sertifikat dari otoritas yang menandatangani sertifikat server. Hal ini memastikan bahwa klien memercayai sertifikat server dan dapat membangun koneksi yang aman.

```typescript
import * as fs from 'node:fs';
import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';

@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'MATH_SERVICE',
        transport: Transport.TCP,
        options: {
          tlsOptions: {
            ca: [fs.readFileSync('<pathToCaFile>', 'utf-8').toString()],
          },
        },
      },
    ]),
  ],
})
export class AppModule {}
```

Property `ca` menerima sebuah array, sehingga Anda dapat mencantumkan beberapa CA jika penyiapan Anda melibatkan lebih dari satu otoritas tepercaya.

Setelah semuanya disiapkan, injeksikan `ClientProxy` seperti biasa dengan decorator `@Inject()`. Komunikasi antar microservice Anda kemudian akan terenkripsi, dengan module TLS milik Node yang menangani detail enkripsinya.

Untuk informasi lebih lanjut, rujuk [dokumentasi TLS](https://nodejs.org/api/tls.html) milik Node.

#### Konfigurasi dinamis

Opsi transport sebuah microservice diteruskan ke `createMicroservice()`, sebelum provider apa pun (seperti `ConfigService` dari package `@nestjs/config`) dapat di-inject. Untuk mengonfigurasi microservice dengan provider yang di-inject, teruskan `AsyncMicroserviceOptions` sebagai gantinya: Nest me-resolve provider yang tercantum dalam `inject` dan meneruskannya ke fungsi `useFactory`, yang mengembalikan opsi transport.

```typescript
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AsyncMicroserviceOptions, Transport } from '@nestjs/microservices';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.createMicroservice<AsyncMicroserviceOptions>(
    AppModule,
    {
      useFactory: (configService: ConfigService) => ({
        transport: Transport.TCP,
        options: {
          host: configService.get<string>('HOST'),
          port: configService.get<number>('PORT'),
        },
      }),
      inject: [ConfigService],
    },
  );

  await app.listen();
}
await bootstrap();
```

#### Berkomunikasi dengan server yang bukan Nest

Sebagian besar pengaturan microservice berkomunikasi dengan setidaknya satu sistem yang tidak mengenal Nest sama sekali: sebuah gateway yang sudah berada di produksi, worker yang ditulis dalam bahasa lain, atau antrean yang juga dikonsumsi oleh layanan lain. Paket yang melewati transport TCP dan Redis memiliki bentuk yang tetap, sehingga sistem tersebut dapat memanggil handler dan menjawab klien tanpa package `@nestjs/microservices`.

Sebuah request memiliki tiga field. `pattern` memilih handler (melalui Redis, channel yang memilihnya, seperti dijelaskan di bawah), `data` adalah apa yang diterima handler, dan `id` mengaitkan balasan dengan request-nya. Nilai `id` berupa angka atau string paling banyak 256 karakter: request dengan `id` selain itu tidak akan mendapat balasan, dan server mencatat error di log.

```json
{ "pattern": "sum", "data": [1, 2], "id": "b7e1c0" }
```

Balasan mengulang `id` tersebut dan membawa `response` atau `err`. Balasan yang berhasil juga menyetel `isDisposed`, yang memberi tahu klien Nest bahwa request telah selesai:

```json
{ "id": "b7e1c0", "response": 3, "isDisposed": true }
```

Tanpa `isDisposed` nilainya tetap sampai ke pemanggil, tetapi `send()` tidak pernah selesai: `lastValueFrom()` dan apa pun yang menunggu observable tersebut ditutup akan menggantung. Ketika handler mengembalikan sebuah stream, server Nest mengirimkan satu balasan untuk setiap nilai yang dipancarkannya, dan menyetel `isDisposed` pada nilai terakhir atau, ketika stream selesai setelah nilai terakhirnya dikirim, dalam balasan tersendiri tanpa `response`.

Request yang gagal mendapatkan `err` sebagai gantinya, yang mengakhiri request baik `isDisposed` disetel maupun tidak:

```json
{ "id": "b7e1c0", "err": { "message": "Division by zero", "status": "error" } }
```

Jangan sertakan field lain apa pun dalam balasan. Klien Nest menganggap paket dengan field yang tidak diharapkan sebagai payload yang bukan balasan Nest, dan seluruh paket tersebut menjadi response.

Paket tanpa `id` dikirim sebagai sebuah event: handler dijalankan dan tidak ada yang dikirim kembali. Itulah bentuk yang dikirim oleh `emit()`:

```json
{ "pattern": "user_created", "data": { "id": 42 } }
```

Balasan yang datang dengan `id` berbeda, atau tanpanya, tidak cocok dengan request mana pun, dan pemanggil terus menunggu. `send()` tidak memiliki timeout default: kecuali pemanggil melewatkannya melalui operator `timeout()` (lihat [Menangani timeout](/microservices/basics#menangani-timeout)), ia menunggu hingga koneksi ditutup, lalu gagal dengan error `Connection closed`. Sebuah `pattern` juga dapat berupa objek alih-alih string, yang dicocokkan oleh Nest berdasarkan key dan value-nya, dengan batasan yang tercantum pada [pola pesan dan event](/microservices/basics#pola-pesan-dan-event). Melalui TCP, klien Nest mengirimkan pattern seperti itu sebagai objek dalam request, tetapi sebagai string, yaitu route-nya, dalam sebuah event, di mana `{{ '{' }} cmd: 'sum' {{ '}' }}` diterima sebagai `{{ '{' }}"cmd":"sum"{{ '}' }}`. Server yang bukan Nest sebaiknya menerima kedua bentuk tersebut.

Transport TCP tidak menulis kedua paket tersebut sebagai JSON polos. `JsonSocket`, socket yang digunakan bersama oleh server dan klien, menempatkan panjang teks JSON terlebih dahulu, lalu `#`, kemudian teks itu sendiri:

```typescript
import { connect } from 'node:net';

const packet = JSON.stringify({ pattern: 'sum', data: [1, 2], id: 'b7e1c0' });
const socket = connect({ host: 'localhost', port: 3000 }, () => {
  socket.write(`${packet.length}#${packet}`);
});
```

Panjang tersebut menghitung unit kode UTF-16 dari teks JSON, yaitu nilai yang dikembalikan `String#length` di JavaScript, bukan byte-nya. Pihak lain yang menulis jumlah byte akan kehilangan sinkronisasi pada payload apa pun yang berisi karakter non-ASCII, seperti huruf beraksen, dan yang menghitung code point Unicode, seperti yang dilakukan `len()` di Python, akan kehilangan sinkronisasi pada karakter di luar bidang dasar (basic plane), seperti emoji.

Transport Redis mempublikasikan paket sebagai teks JSON biasa, dan di sana channel tempat paket dipublikasikan memilih handler, bukan field `pattern`-nya. Request atau event untuk pattern `sum` dipublikasikan pada channel `sum`, dan balasan untuk suatu request pada channel `sum.reply`. Pattern objek menggunakan route-nya sebagai nama channel, seperti `{{ '{' }}"cmd":"sum"{{ '}' }}`.

Melalui TCP dan Redis, metadata yang dilampirkan klien dengan `setOnDispatchHook()` dikirim dalam field `metadata` paket, yaitu sebuah record berisi nilai string. Transport lain membawanya sebagai header, seperti dijelaskan dalam [mengirim metadata di setiap pesan](/microservices/basics#mengirim-metadata-bersama-setiap-pesan).
