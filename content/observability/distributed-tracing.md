### Distributed tracing

Sebuah **trace** adalah segala sesuatu yang dicatat oleh aplikasi Anda di bawah satu trace id: request atau job yang memulainya, serta setiap span di bawahnya. Di dalam satu layanan, hal ini terjadi secara otomatis. SDK menghasilkan trace id saat pekerjaan dimulai, dan setiap span di bawahnya, termasuk yang Anda tambahkan secara manual dengan [`TracerService`](/observability/manual-instrumentation), mewarisinya.

Antarlayanan, hal ini bergantung pada channel yang digunakan. Panggilan HTTP dan queue job membawa trace id secara otomatis, begitu pula transport microservice bawaan pada versi `@nestjs/microservices` yang cukup baru (12.0.4 untuk TCP dan Redis, 12.3.3 untuk NATS, Kafka, RabbitMQ, MQTT 5, dan gRPC). Pada versi yang lebih lama, trace id perlu diteruskan secara manual. Satu tindakan pengguna yang menyentuh lebih dari satu layanan (panggilan API yang diteruskan ke layanan gRPC, atau pesan yang dikirim ke aplikasi lain melalui transport microservice) akan tampil sebagai **satu trace** di dasbor Anda hanya jika setiap layanan yang terlibat menggunakan trace id yang sama. Jika tidak, masing-masing layanan akan membuat trace id sendiri melalui `traceIdGenerator`, dan tindakan tersebut akan tampil sebagai beberapa trace yang terpisah, satu untuk setiap layanan.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/service-flow.webp" alt="Trace correlation across services" /></figure>

Ketika penerusan diperlukan, hal tersebut dilakukan di kode aplikasi, bukan di pengaturan dasbor, dan polanya selalu sama: pemanggil menyertakan trace id saat ini pada channel apa pun yang dimiliki protokol, dan `traceIdGenerator` di sisi penerima membacanya kembali. Halaman ini menunjukkan caranya untuk setiap transport.

#### Membaca trace id saat ini

Untuk meneruskan trace id ke layanan downstream, sebuah layanan terlebih dahulu membaca trace id yang sedang digunakannya. `TracerService.currentTraceId()` mengembalikannya:

```typescript
@@filename(orders.service)
import { Injectable } from '@nestjs/common';
import { TracerService } from '@nestjs/observe';

@Injectable()
export class OrdersService {
  constructor(private readonly tracerService: TracerService) {}

  async report(orderId: string) {
    const traceId = this.tracerService.currentTraceId();
    // ...forward traceId to the next service
  }
}
```

Method ini membaca dari context store yang sama dengan `getAttribute()`/`setAttribute()`, dan mengembalikan `null` di luar konteks yang di-trace. Jika kode Anda dapat berjalan di luar trace, seperti pada startup hook, periksa nilai `null` sebelum mengatur header.

#### HTTP ke HTTP

Propagasi HTTP berjalan otomatis di kedua arah. Pada arah masuk, `traceIdGenerator` bawaan mengadopsi header `x-request-id` yang valid dan jika tidak ada akan membuat UUID berurutan waktu (v7). Pada arah keluar, SDK menambahkan trace id saat ini sebagai `x-request-id` ke request keluar yang belum memilikinya, sehingga panggilan dari satu layanan yang terinstrumentasi ke layanan lain masuk ke dalam trace yang sama tanpa perlu kode aplikasi.

Propagasi keluar mencakup `fetch` dan `undici`, termasuk [HTTP client](/application/http-client), pada setiap versi Node yang didukung, serta client yang dibangun di atas `node:http` (axios, got, `@nestjs/axios`) pada Node 22.12 ke atas, yaitu rilis pertama yang memungkinkan header ditambahkan setelah objek request dibuat. Untuk membatasi host mana saja yang menerima header tersebut, atau menonaktifkannya, lihat [`outgoing.http.propagateTraceId`](/observability/sdk#query-basis-data-dan-http-keluar).

Pada versi Node yang lebih lama dengan client berbasis axios, daftarkan request interceptor sekali untuk meneruskan id tersebut secara manual:

```typescript
@@filename(orders.module)
@Module({
  imports: [HttpModule],
})
export class OrdersModule implements OnModuleInit {
  constructor(
    private readonly httpService: HttpService,
    private readonly tracerService: TracerService,
  ) {}

  onModuleInit() {
    this.httpService.axiosRef.interceptors.request.use((config) => {
      config.headers['x-request-id'] = this.tracerService.currentTraceId();
      return config;
    });
  }
}
```

> info **Petunjuk** Banyak reverse proxy dan load balancer (nginx, Envoy, AWS ALB) dapat mengatur `x-request-id` pada setiap request masuk. Saat melakukannya, trace id di dasbor Anda akan cocok dengan request id pada access log proxy Anda. Dengan opsi [`openTelemetry`](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry) aktif, W3C `traceparent` memiliki prioritas lebih tinggi daripada `x-request-id` yang menyebutkan trace berbeda.

#### OpenTelemetry dan W3C Trace Context

Layanan yang diinstrumentasi dengan OpenTelemetry meneruskan trace pada header W3C `traceparent`, bukan pada `x-request-id`. Saat opsi `openTelemetry` aktif, SDK membaca `traceparent` ketika masuk, dan trace id yang disebutkannya menjadi trace id milik request tersebut. Saat keluar, SDK mengirim `traceparent` di samping `x-request-id`. Sebuah layanan Nest kemudian bergabung dengan trace yang dibagikan oleh layanan-layanan di sekitarnya, apa pun bahasa pemrograman yang digunakan. Lihat [Berjalan berdampingan dengan OpenTelemetry](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry).

#### Dari browser

Sebuah trace juga dapat dimulai di browser. Halaman yang menjalankan browser SDK, `@nestjs/observe-browser`, mengirim trace id dari tampilan halamannya bersama panggilan ke API Anda, dalam header W3C `traceparent` dengan anggota `observe` di dalam `tracestate`. Sejak `@nestjs/observe` 0.3.30, `traceIdGenerator` default melaporkan request di bawah trace tersebut, mendahului `x-request-id`, sehingga tampilan halaman dan request Nest yang ditimbulkannya menjadi satu trace. Tidak ada hal lain yang mengirim anggota tersebut, jadi aplikasi yang tidak pernah menjalankan browser SDK akan menamai request-nya persis seperti sebelumnya.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/browser-trace.webp" alt="A page view's trace, with the Nest request under the call that made it" /></figure>

Apa yang diperlukan bergantung pada dari mana API disajikan:

- **Same origin** - frontend dan API disajikan dari satu origin: tidak ada yang perlu dikonfigurasi.
- **Origin lain** - cantumkan origin API di dalam `tracePropagationTargets` milik browser SDK, dan izinkan konfigurasi CORS API Anda untuk menerima header request `traceparent` dan `tracestate`.
- **`traceIdGenerator` milik Anda sendiri** akan menggantikan default, termasuk perilaku adopsi ini.

Lihat [Pemantauan frontend](https://www.observe.nestjs.com/documentation/frontend#joining-the-trace 'Joining the trace') untuk sisi browser, dan [Web frontend](/observability/dashboard#frontend-web) untuk melihat apa yang dilakukan dashboard terhadap trace yang digabungkan.

#### gRPC

gRPC tidak memiliki header, hanya metadata. Pada `@nestjs/microservices` 12.3.3 atau yang lebih baru, trace id mengalir di dalamnya secara otomatis: SDK menambahkan trace id saat ini sebagai metadata `x-request-id` pada setiap panggilan yang dilakukan melalui `ClientGrpc` yang terdaftar sebagai provider (misalnya, dengan `ClientsModule`), dan `traceIdGenerator` default dari layanan gRPC mengadopsinya, sehingga tidak diperlukan kode aplikasi apa pun. Metadata yang Anda kirimkan sendiri ke sebuah panggilan akan diprioritaskan: `x-request-id` di dalamnya adalah yang akan diadopsi oleh layanan. Dengan opsi [`openTelemetry`](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry) aktif, metadata juga membawa W3C `traceparent`, sehingga server gRPC yang diinstrumentasi dengan OpenTelemetry, dalam bahasa apa pun, dapat melanjutkan trace tersebut.

Pada versi yang lebih lama, pemanggil melampirkan trace id sebagai metadata, dan layanan gRPC menimpa (override) `traceIdGenerator` untuk membacanya kembali, karena generator default tidak membaca metadata gRPC di sana:

```typescript
@@filename(caller)
import { Metadata } from '@grpc/grpc-js';

const metadata = new Metadata();
const traceId = this.tracerService.currentTraceId();
if (traceId) {
  metadata.set('x-request-id', traceId);
}
this.heroesService.findOne({ id: 1 }, metadata);
```

```typescript
@@filename(app.module)
import { randomUUID } from 'node:crypto';

// gRPC service - passed to createObserveModule(), not forRoot()
export const { ObserveModule, ObserveInstrument } = createObserveModule({
  traceIdGenerator: (call: any) => {
    const inbound = call.metadata?.get?.('x-request-id')?.[0];
    return typeof inbound === 'string' && inbound.length > 0
      ? inbound
      : randomUUID(); // no id was propagated - this call started its own trace
  },
});
```

Lihat bab [gRPC](/microservices/grpc) untuk cara membaca dan menulis metadata di kedua sisi panggilan.

#### TCP, Redis, NATS, dan transport microservice lainnya

Setiap transport microservice bawaan membawa trace id secara otomatis, setelah kedua layanan menjalankan `@nestjs/microservices` versi yang cukup baru, dengan `@nestjs/observe` 0.3.0 atau yang lebih baru:

| Transport  | Sejak `@nestjs/microservices`              | Trace id dikirim                     |
| ---------- | ------------------------------------------ | ------------------------------------ |
| TCP, Redis | 12.0.4                                     | di dalam paket                       |
| NATS       | 12.3.3                                     | sebagai header pesan                 |
| Kafka      | 12.3.3                                     | sebagai header record                |
| RabbitMQ   | 12.3.3                                     | pada property `headers` pesan        |
| MQTT       | 12.3.3, melalui MQTT 5 (`protocolVersion: 5`) | sebagai user property             |
| gRPC       | 12.3.3                                     | sebagai metadata panggilan (lihat [gRPC](#grpc)) |

SDK melampirkan trace id saat ini, sebagai `x-request-id`, ke setiap paket yang dikirim melalui `ClientProxy` yang terdaftar sebagai provider (misalnya, dengan `ClientsModule`), dan `traceIdGenerator` default di sisi penerima mengadopsinya, sehingga tidak diperlukan kode aplikasi apa pun. Pada transport yang membawanya sebagai header, header dengan nama yang sama yang diatur sendiri oleh kode Anda, baik pada record builder maupun pada opsi `headers` atau `userProperties` klien, akan mengungguli milik SDK. Karena id tersebut hanyalah header `x-request-id` biasa di sana, layanan yang tidak ditulis dengan Nest dapat membacanya, atau mengirimkannya ke layanan Nest. Dengan opsi [`openTelemetry`](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry) aktif, sebuah W3C `traceparent` juga dikirim di sampingnya dengan cara yang sama, sehingga layanan yang diinstrumentasi dengan OpenTelemetry, dalam bahasa apa pun, dapat melanjutkan trace tersebut.

Pada `@nestjs/microservices` versi yang lebih lama, dan melalui MQTT 3.1.1 yang tidak memiliki user properties, trace id tidak dikirim secara otomatis, dan setiap layanan memulai trace-nya sendiri. Jika Anda tidak dapat melakukan upgrade, teruskan id tersebut di dalam header yang didukung oleh transport tersebut (`NatsRecordBuilder#setHeaders()`, `RmqRecordBuilder#setOptions({{ '{' }} headers {{ '}' }})`, `headers` milik pesan Kafka), dan timpa `traceIdGenerator` untuk membacanya kembali dari context yang diberikan oleh transport tersebut:

```typescript
@@filename(app.module)
import { randomUUID } from 'node:crypto';

// receiving service, over NATS
export const { ObserveModule, ObserveInstrument } = createObserveModule({
  traceIdGenerator: (ctx: any) =>
    ctx.getHeaders?.()?.get('x-request-id') || randomUUID(),
});
```

Generator tersebut menerima objek context milik transport, sehingga kode yang sama berfungsi untuk pesan request-response (`send()`) dan berbasis event (`emit()`). Transport kustom membawa id seperti transport bawaan ketika kliennya mengirimkan `metadata` paket bersamanya, dan context-nya mengembalikannya dari method `getMetadata()`: generator default akan mengadopsi `x-request-id` dari sana.

> warning **Peringatan** `traceIdGenerator` yang sama dipanggil baik untuk HTTP request maupun context RPC. Dalam [aplikasi hybrid](/faq/hybrid-application) yang melayani HTTP sekaligus transport microservice, tulis generator secara defensif: periksa `headers` terlebih dahulu, lalu beralih ke context milik transport jika tidak tersedia.

#### GraphQL

Tidak ada konfigurasi tambahan yang diperlukan saat server GraphQL berada di balik lapisan HTTP layanan yang sama. Server tersebut akan bergabung dengan trace mana pun yang sudah dibuka oleh agen HTTP untuk request tersebut, yang mungkin saja dipropagasikan melalui `x-request-id` seperti yang dijelaskan di atas. Hanya operasi tanpa trace HTTP yang melingkupinya, seperti subscription melalui WebSocket mentah, yang memerlukan penanganan terpisah, dan saat ini belum ada hook propagasi bawaan untuk kasus tersebut.

#### Queue job (BullMQ dan Bull)

Propagasi queue bersifat otomatis. Ketika sebuah job ditambahkan dari dalam operasi yang di-trace (request handler, RPC handler, job lain), SDK menempelkan trace id saat ini ke opsi job tersebut, dan processor yang mengambil job tersebut berjalan di bawah id itu alih-alih membuat id baru. Request dan setiap job yang dimasukkannya ke antrean ditampilkan sebagai satu trace, tanpa memerlukan kode aplikasi apa pun:

```typescript
@@filename(orders.controller)
@Post()
async create(@Body() dto: CreateOrderDto) {
  const order = await this.ordersService.create(dto);
  // The job inherits this request's trace id
  await this.ordersQueue.add('send-confirmation', { orderId: order.id });
  return order;
}
```

Hal ini bekerja dengan cara yang sama untuk `@nestjs/bullmq` dan `@nestjs/bull`, baik untuk `add()` maupun `addBulk()`, serta baik saat worker berjalan di proses yang sama dengan producer maupun di layanan terpisah: id tersebut dikirim melalui Redis bersama job. Job yang diulang (retried) tetap mempertahankan id saat pertama kali dimasukkan ke antrean, sehingga setiap percobaan masuk ke dalam trace yang sama.

Dua kasus secara sengaja memulai trace-nya sendiri:

- **Job berulang dan handler `@nestjs/schedule`.** Sebuah jadwal bertahan lebih lama daripada operasi yang mendaftarkannya, sehingga setiap eksekusi menjadi trace-nya sendiri alih-alih menjadi bagian dari trace yang terus membesar yang terikat pada request mana pun yang menyiapkan jadwal tersebut.
- **Job yang ditambahkan di luar operasi yang di-trace**, misalnya dari hook bootstrap atau skrip biasa. Tidak ada trace yang dapat diwarisi.

> info **Petunjuk** Trace id disimpan di bawah opsi job `observeTraceId`. Untuk melampirkan job ke trace yang tidak terlihat oleh SDK (misalnya, job yang dimasukkan ke antrean oleh producer non-Nest), atur sendiri opsi tersebut saat menambahkan job.

Dengan opsi [`openTelemetry`](/observability/opentelemetry#berjalan-berdampingan-dengan-opentelemetry) aktif, sejak `@nestjs/observe` 0.3.23, sebuah job juga membawa konteks trace W3C tempat ia ditambahkan, di bawah opsi job `observeTraceparent`, dan processor berjalan di dalamnya. OpenTelemetry SDK di dalam proses yang menjalankan job kemudian melanjutkan trace milik request tersebut: span job di backend OpenTelemetry Anda, serta layanan-layanan yang dipanggil oleh job, berada dalam trace yang sama dengan request, sama seperti job tersebut berada di Observe. Dengan add-on OpenTelemetry milik BullMQ sendiri, [`bullmq-otel`](https://www.npmjs.com/package/bullmq-otel), pada queue dan worker, processor berjalan di dalam span consumer yang dibuka oleh add-on tersebut—sebuah span dari trace yang sama—dan sejak `@nestjs/observe` 0.3.24 span job berada di dalamnya.

> warning **Peringatan** Pewarisan trace untuk job memerlukan `@nestjs/observe` 0.3.0 atau yang lebih baru pada **kedua** layanan yang menambahkan job dan layanan yang memprosesnya. Dengan producer versi lebih lama, job tidak membawa id dan setiap eksekusi akan membuka trace-nya sendiri, seperti sebelumnya.

#### Seperti apa tampilan trace di dashboard

Setelah layanan-layanan menyepakati sebuah trace id, halaman detail trace menampilkan setiap eksekusi yang berjalan di bawahnya—lintas layanan, request, dan job—sebagai satu waterfall: kedalaman nesting sebagai indentasi, durasi sebagai panjang batang, dan posisi horizontal sebagai waktu saat span berjalan. Saat membacanya, ingat hal-hal berikut:

- **Self time** adalah angka yang paling penting. Durasi sebuah span dikurangi waktu yang digunakan oleh child-nya adalah waktu yang dihabiskan span tersebut di dalam kodenya sendiri. Mengurutkan berdasarkan durasi total selalu menempatkan controller di paling atas (karena mencakup segalanya); mengurutkan berdasarkan self time akan memunculkan panggilan repository yang sebenarnya paling banyak memakan waktu. Setiap halaman eksekusi memiliki tabel span yang diurutkan dengan cara ini.
- **Child yang tumpang tindih akan ditandai.** Saat jumlah durasi child dari sebuah span lebih besar daripada durasi span itu sendiri, berarti child tersebut berjalan secara bersamaan (`Promise.all`, parallel fan-out) dan baris tersebut akan menandainya.
- **Span yang gagal akan ditandai**, dan halaman eksekusi dibuka dengan kartu error untuk span pertama yang melempar error - class, pesan, stack trace yang dipangkas dengan frame penyebab ditandai, serta baris kode sumber di sekitarnya saat [`sourceContext`](/observability/sdk#konteks-sumber-error) aktif.
- **Log mengikuti waktu trace.** Dengan `forwardLogs` aktif, setiap baris ditempatkan pada offset-nya dari awal trace dan diberi label dengan span yang sedang berjalan ketika baris tersebut ditulis; mengarahkan kursor ke sebuah baris akan menandai momen tersebut pada waterfall.

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/traces.webp" alt="Trace waterfall" /></figure>

Dari eksekusi mana pun yang gagal atau sangat lambat, tombol **Copy agent prompt** mengemas seluruh halaman (konteks, error, stack trace beserta kode sumber, span teratas berdasarkan self time, dan log) sebagai prompt markdown mandiri untuk agen pemrograman. Lihat [Dashboard](/observability/dashboard#menyerahkan-kegagalan-ke-agen-pemrograman).
