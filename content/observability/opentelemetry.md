### OpenTelemetry

[OpenTelemetry](https://opentelemetry.io/ 'OpenTelemetry') adalah standar netral vendor untuk trace, metrik, dan log. Anda melakukan instrumentasi aplikasi satu kali, mengirim datanya ke backend kompatibel mana pun - Jaeger, Grafana Tempo, atau salah satu dari banyak vendor yang menerima protokol OpenTelemetry (OTLP) - dan dapat mengganti backend di kemudian hari tanpa menyentuh kode aplikasi.

Untuk layanan Nest dalam sistem Anda, baik seluruh backend maupun sebagian darinya, Anda tidak perlu memilih antara OpenTelemetry dan [NestJS Observe](/observability/overview): Observe bekerja secara mandiri maupun berdampingan dengan OpenTelemetry yang sudah Anda miliki, dan layanan yang ditulis dalam bahasa lain berbagi trace-nya melalui OpenTelemetry. Halaman ini menunjukkan apa yang direkam masing-masing untuk aplikasi Nest, cara [menjalankan keduanya bersama](#berjalan-berdampingan-dengan-opentelemetry), serta cara [menyiapkan OpenTelemetry](#penyiapan-tanpa-kode) di dalam aplikasi Nest.

#### Apa yang ditambahkan NestJS Observe

OpenTelemetry melakukan instrumentasi aplikasi Node.js dari luar: ia mem-patch HTTP server, router, dan database driver saat dimuat. Ia tidak memiliki cara untuk melihat struktur yang dibangun Nest di antaranya, sehingga sebuah trace dibaca dalam kosakata library. Sebuah `POST /orders` yang lambat di backend OpenTelemetry terlihat kurang lebih seperti ini pada NestJS 11 (pada NestJS 12, dua span Nest tersebut juga tidak ada):

```bash
POST /orders                          1,812 ms
  OrdersController.create             1,806 ms
    create                            1,806 ms
      pg.query SELECT customers          11 ms
      POST api.stripe.com             1,747 ms
```

NestJS Observe melakukan instrumentasi framework dari dalam. Nest menyerahkan setiap provider yang dibuatnya kepada Observe, melalui opsi `instrument` pada `NestFactory.create()`, sehingga setiap pemanggilan method pada controller, service, repository, guard, interceptor, atau pipe menjadi span yang dinamai sesuai nama yang Anda berikan. Request yang sama di Observe:

```bash
POST /orders                          1,812 ms
  AuthGuard.canActivate                   3 ms
  OrdersController.create             1,806 ms   self 1 ms
    OrdersService.create              1,805 ms   self 6 ms
      CustomersService.findById          12 ms
        SELECT customers                 11 ms
      PricingService.quote               38 ms
      PaymentsService.charge          1,749 ms
        POST api.stripe.com           1,747 ms
```

Tidak ada yang menulis span untuk `PricingService.quote`, dan tidak ada yang perlu menebak sebelumnya bahwa method itu mungkin penting. Karena tree-nya lengkap, Observe dapat menghitung waktu yang dihabiskan setiap method sendiri (self time) alih-alih mengandalkan tebakan. Dengan OpenTelemetry, mendapatkan tree yang sama berarti menambahkan span secara manual ke setiap method yang Anda perhatikan - kode yang harus ditulis, terus diperbarui, dan hanya pernah mencakup hal-hal yang sudah dicurigai seseorang sebelumnya (lihat [Menambahkan span Anda sendiri](#menambahkan-span-anda-sendiri)).

Perbedaan ini berlanjut melewati request:

- **Tidak ada yang perlu dijalankan.** Pipeline OpenTelemetry terdiri dari SDK, exporter, biasanya collector, dan backend untuk menyimpan, melakukan query, serta memberi alert pada data tersebut. Observe hanya berupa satu perintah, `npx @nestjs/observe link`, yang memasang SDK, menghubungkannya ke aplikasi Anda, dan menulis API key ke dalam `.env`. Tidak ada collector maupun backend yang perlu dioperasikan.
- **Blok bangunan Nest, direkam sebagaimana mestinya.** Consumer antrean (queue), handler `@Cron()`, resolver GraphQL, handler microservice, dan gateway WebSocket masing-masing direkam sebagai jenis operasi tersendiri, dan job BullMQ atau Bull berbagi trace yang sama dengan request yang memasukkannya ke antrean.
- **Selalu selaras dengan framework.** Observe dibangun dan dipelihara oleh tim Nest, berdampingan dengan Nest itu sendiri. Sebaliknya, instrumentasi Nest milik OpenTelemetry belum mendukung NestJS 12 (lihat [Apa yang direkam untuk Nest](#apa-yang-direkam-untuk-nest)).
- **Lebih dari sekadar trace.** Pemantauan error dengan konteks kode sumber, waktu tunggu antrean dan percobaan ulang (retry), rincian per class tentang ke mana waktu dihabiskan, profiling runtime, dan rilis hadir dalam SDK yang sama, pada setiap paket, termasuk paket gratis.

OpenTelemetry mencakup area yang memang sengaja tidak dicakup Observe:

- Observe hanya melakukan instrumentasi NestJS di Node.js. Layanan yang ditulis dalam bahasa lain berbagi trace-nya melalui OpenTelemetry: dengan [opsi `openTelemetry`](#berjalan-berdampingan-dengan-opentelemetry), layanan Nest bergabung dengan trace W3C yang mereka propagasikan di header `traceparent`, dan dengan [ekspor OTLP](#mengekspor-span-melalui-otlp) span-nya masuk ke backend yang menyimpan span mereka. Tanpa opsi tersebut, layanan dikorelasikan melalui header `x-request-id` (lihat [Distributed tracing](/observability/distributed-tracing)).
- Observe adalah layanan terkelola (hosted), dan tidak menerima ingest OTLP: span dari OpenTelemetry SDK tidak muncul di Observe. Observe dapat mengekspor span-nya sendiri ke backend OpenTelemetry Anda melalui OTLP, di samping apa yang dikirimkannya ke Observe (lihat [Mengekspor span melalui OTLP](#mengekspor-span-melalui-otlp)).
- Instrumentasi library-nya merekam sebuah client di mana pun ia dipanggil. Observe melakukan instrumentasi database driver dan HTTP client dengan cara itu, serta client lainnya sebagai provider: client Redis atau Kafka yang didaftarkan sebagai provider, sebagaimana hampir selalu terjadi dalam aplikasi Nest, mendapatkan satu span untuk setiap pemanggilan, tetapi client yang dibuat di luar dependency injection tidak direkam.

Jadi keduanya saling melengkapi. OpenTelemetry menjadi fondasi ketika netralitas vendor, menyimpan telemetri di infrastruktur Anda sendiri, atau menampung span setiap layanan dalam satu backend merupakan suatu keharusan. NestJS Observe memberi layanan Nest Anda pandangan tingkat framework: secara mandiri, atau [berdampingan dengan OpenTelemetry](#berjalan-berdampingan-dengan-opentelemetry), dalam trace yang sama dengan bagian lain sistem Anda.

Untuk penjelasan lengkapnya, lihat [NestJS and OpenTelemetry: why we instrument the framework itself](https://dev.to/nestjs/nestjs-and-opentelemetry-why-we-instrument-the-framework-instead-50i6).

#### Berjalan berdampingan dengan OpenTelemetry

NestJS Observe dapat mencakup layanan-layanan Nest dalam sistem yang selain itu menjalankan OpenTelemetry, dan dapat berjalan di dalam aplikasi Nest berdampingan dengan OpenTelemetry SDK. Untuk keduanya, aktifkan opsi `openTelemetry`:

```typescript
ObserveModule.forRoot({
  // ...
  openTelemetry: true,
});
```

Saat opsi ini aktif:

- **Request dalam trace W3C mempertahankan ID trace tersebut.** Ketika request masuk membawa header `traceparent` - dari layanan yang diinstrumentasi dengan OpenTelemetry dalam bahasa apa pun, atau dari mesh atau load balancer yang melakukan tracing - Observe melaporkannya di bawah trace ID tersebut, sehingga ia memiliki ID yang sama dengan bagian lain trace di backend OpenTelemetry Anda. Header `x-request-id` hanya dipertahankan apabila merujuk pada trace yang sama, yaitu yang dikirim oleh layanan lain yang menjalankan Observe. Header yang tidak berkaitan, seperti ID yang dibubuhkan Envoy dan Istio pada setiap request, akan diabaikan.
- **Pemanggilan keluar dari layanan meneruskan trace.** Setiap pemanggilan keluar mengirim `traceparent` di samping `x-request-id`, dengan span pemanggilan tersebut sendiri sebagai parent, serta meneruskan `tracestate` dan keputusan sampling pemanggil, sehingga span layanan berikutnya bersarang di bawah pemanggilan tersebut. Ini mencakup `fetch` dan `undici` di setiap versi Node.js yang didukung, serta client yang dibangun di atas `node:http` pada Node.js 22.12 ke atas.
- **OpenTelemetry SDK dalam proses yang sama menentukan trace.** Observe melaporkan setiap request di bawah trace ID dari span yang dibuka SDK untuk request tersebut, termasuk request yang memulai trace, dan menyerahkan `traceparent` pada pemanggilan keluar kepada SDK. Sebuah request kemudian memiliki satu trace ID di kedua alat, dan setiap pemanggilan membawa tepat satu `traceparent`. SDK tetap merekam span-nya, dan Observe menambahkan span tingkat provider. Jika SDK mempropagasi B3 alih-alih W3C Trace Context, Observe tetap mengikuti trace-nya dan menambahkan `traceparent` pada trace tersebut di samping header B3.
- **Job antrean dan pesan microservice tetap berada dalam trace request di kedua alat.** Mulai `@nestjs/observe` 0.3.23, job BullMQ atau Bull yang ditambahkan saat request ditangani, serta pesan yang dikirim melalui client yang didaftarkan dengan `ClientsModule` melalui transport yang membawa trace ID (TCP dan Redis pada `@nestjs/microservices` 12.0.4 ke atas; NATS, Kafka, RabbitMQ, MQTT 5, dan gRPC pada 12.3.3 ke atas), membawa konteks trace W3C request tersebut di samping trace ID-nya. Consumer yang diinstrumentasi dengan OpenTelemetry, dalam bahasa apa pun, melanjutkan trace darinya. Dalam layanan Nest yang menjalankan OpenTelemetry SDK, Observe menyerahkan konteks tersebut ke SDK, yang tidak memiliki instrumentasi untuk BullMQ maupun transport TCP dan Redis milik Nest: span SDK di dalam job atau handler, serta `traceparent` pada pemanggilan yang mereka lakukan, menjadi bagian dari trace request, sebagaimana job dan handler tersebut di Observe. Apabila suatu instrumentasi memang membawa trace - add-on [`bullmq-otel`](https://www.npmjs.com/package/bullmq-otel) milik BullMQ, atau instrumentasi gRPC milik SDK - span job atau handler akan bersarang di bawah span yang dibukanya (dengan `bullmq-otel`, mulai `@nestjs/observe` 0.3.24).

Trace ID tersebut dibagikan bersama. Dengan [ekspor OTLP](#mengekspor-span-melalui-otlp) aktif, span layanan Nest juga ikut dibagikan: backend OpenTelemetry Anda menampilkan seluruh trace, dan Observe menampilkan bagian layanan Nest. Tanpanya, backend menampilkan bagian layanan lain dari sebuah trace, dan Observe menampilkan bagian layanan Nest. Observe menulis trace ID W3C sebagai UUID, dan kedua bentuk tersebut dapat digunakan di Observe: `4bf92f3577b34da6a3ce929d0e0e4736` dari Jaeger atau Tempo menemukan trace yang sama dengan `4bf92f35-77b3-4da6-a3ce-929d0e0e4736`.

Tanpa opsi ini, Observe hanya membaca dan mengirim `x-request-id`, serta membiarkan OpenTelemetry SDK mana pun di dalam proses. Job dan pesan tetap berada dalam trace di Observe: job BullMQ atau Bull yang ditambahkan saat request ditangani berjalan di bawah trace ID request tersebut, baik worker-nya berjalan di proses yang sama maupun di layanan lain, begitu pula pesan yang dikirim melalui transport microservice yang membawa trace ID sendiri ([Distributed tracing](/observability/distributed-tracing) menunjukkan transport mana saja yang mendukungnya, mulai versi berapa).

> info **Petunjuk** Opsi ini bekerja berdampingan dengan pelaporan ke NestJS Observe. Mulai `@nestjs/observe` 0.3.24, opsi ini aktif sejak aplikasi mulai berjalan, sehingga request pertama dari instance baru tetap berada dalam trace di sekitarnya; sebelum 0.3.24, opsi ini baru aktif setelah batch pertama diterima oleh collector. Opsi ini tetap aktif selama terjadi gangguan dan pembatasan laju (rate limit) di collector, sehingga gangguan pada Observe tidak memecah trace yang berjalan melalui layanan Anda yang lain. Opsi ini hanya berhenti sementara, dengan satu baris log, ketika collector menolak kredensial aplikasi atau worker SDK sedang tidak aktif. Request yang ditangani di antaranya di-trace seperti saat opsi nonaktif. Dengan `enabled: false`, atau tanpa kredensial, opsi ini tidak pernah aktif.

> warning **Peringatan** NestJS Observe dan OpenTelemetry SDK sama-sama memasang hook pada database driver. Kombinasi ini telah diuji dengan `pg`; cobalah dengan driver yang Anda gunakan di lingkungan staging sebelum masuk ke produksi.

#### Mengekspor span melalui OTLP

Mulai `@nestjs/observe` 0.3.23, dengan opsi `openTelemetry` diaktifkan, Observe juga dapat mengekspor span yang direkamnya ke backend OpenTelemetry Anda melalui OTLP/HTTP - OpenTelemetry Collector, Jaeger, Grafana Tempo, atau vendor mana pun yang menerima OTLP. Bagian trace milik layanan Nest, hingga ke method provider, kemudian berada di waterfall yang sama dengan layanan di sekitarnya. Arahkan opsi `otlp` ke endpoint OTLP/HTTP backend:

```typescript
ObserveModule.forRoot({
  // ...
  openTelemetry: true,
  otlp: {
    endpoint: 'http://localhost:4318',
  },
});
```

`otlp: true` sebagai gantinya membaca endpoint, header, protokol, dan nama layanan dari variabel standar `OTEL_EXPORTER_OTLP_*`, `OTEL_SERVICE_NAME`, dan `OTEL_RESOURCE_ATTRIBUTES`; variabel tersebut tidak pernah mengaktifkan ekspor dengan sendirinya. Encoding bawaannya adalah `http/protobuf`, dan `protocol: 'http/json'` beralih ke JSON. gRPC tidak didukung, jadi arahkan endpoint ke port HTTP backend, secara konvensi 4318.

Setiap request menjadi server span, di bawah span pemanggil ketika tiba dalam sebuah trace, dan setiap job antrean menjadi consumer span. Span controller, provider, dan manual di bawahnya menjadi internal span, sedangkan query basis data dan panggilan keluar menjadi client span; span panggilan keluar adalah induk dari apa yang diekspor layanan berikutnya. Error direkam sebagai status span dan event `exception`, disamarkan sebagaimana halnya untuk Observe. Request yang trace-nya tidak di-sample oleh pemanggil tidak diekspor.

Ekspor berjalan berdampingan dengan pelaporan ke NestJS Observe, tidak pernah menggantikannya, dan setiap paket menyertakannya:

- **Paket berbayar** mengekspor setiap trace yang direkam SDK, apa pun yang kemudian disimpan Observe dari salinannya sendiri.
- **Gratis** mengekspor apa yang disimpan Observe. Setelah aplikasi Anda mengirim 30.000 event dalam satu hari UTC, atau kuota bulanan habis, sebagian besar waterfall dijeda, dan request serta job di baliknya diekspor tanpa span di bawahnya. Server error, job yang gagal, dan apa pun yang lebih dari 1 dtk tetap menyimpan trace lengkapnya. Selama collector tidak dapat dijangkau, apa yang disimpan Observe tidak dapat diketahui, sehingga ekspor paket Gratis dijeda beberapa menit setelah gangguan terjadi dan dilanjutkan pada batch berikutnya yang diterima collector.

> info **Petunjuk** Ekspor dimulai dengan batch pertama yang diterima collector, yang balasannya menyatakan apa yang termasuk dalam paket aplikasi, dan log menyatakan kapan ekspor diaktifkan. Ekspor dijeda setiap kali opsi `openTelemetry` dijeda. Tanpa opsi `openTelemetry`, atau tanpa kredensial, tidak ada yang diekspor, dan SDK menjelaskan alasannya saat startup.

#### Penyiapan tanpa kode

> info **Petunjuk** Sebagian besar dokumentasi Node.js OpenTelemetry mengasumsikan aplikasi hasil kompilasi berjalan sebagai CommonJS. Aplikasi yang dibuat dengan `nest new` pada Nest 12 adalah ES module, yang memerlukan flag loader tambahan. Kedua varian ditampilkan di bawah ini. Pada Nest 12, build CommonJS juga memerlukan flag tersebut, karena package `@nestjs/*` adalah ES module dan mengimpor Express sendiri. Tanpanya, Express tidak diinstrumentasi dan HTTP span diberi nama tanpa route-nya.

Cara tercepat untuk mendapatkan trace dari aplikasi Nest adalah instrumentasi tanpa kode milik OpenTelemetry. Instal API dan bundel auto-instrumentations:

```bash
$ npm i --save @opentelemetry/api @opentelemetry/auto-instrumentations-node
```

Instrumentasi harus dimuat sebelum Nest dan library yang di-patch olehnya, sehingga diletakkan pada baris perintah `node` alih-alih di dalam `main.ts`. Untuk build CommonJS:

```bash
$ OTEL_SERVICE_NAME=orders-api \
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
  node --require @opentelemetry/auto-instrumentations-node/register dist/main.js
```

Untuk build ES module, loader hook OpenTelemetry juga diperlukan:

```bash
$ OTEL_SERVICE_NAME=orders-api \
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
  node --experimental-loader=@opentelemetry/instrumentation/hook.mjs \
  --import @opentelemetry/auto-instrumentations-node/register dist/main.js
```

Jika platform Anda memulai proses untuk Anda dan Anda tidak dapat mengubah perintahnya, letakkan flag yang sama di variabel lingkungan `NODE_OPTIONS`.

Span dikirim melalui OTLP ke endpoint yang Anda konfigurasi. Untuk melihatnya secara lokal, Jaeger berjalan dalam satu container dan menerima OTLP pada port 4318:

```bash
$ docker run --rm -p 16686:16686 -p 4318:4318 jaegertracing/jaeger
```

Buka `http://localhost:16686`, kirim request ke aplikasi Anda, dan trace akan muncul di bawah nama layanan yang Anda tetapkan.

#### Mengonfigurasi SDK dalam kode

Untuk memilih exporter, sampler, atau instrumentasi sendiri, jalankan SDK dari file Anda sendiri alih-alih entry point `register`:

```bash
$ npm i --save @opentelemetry/api @opentelemetry/sdk-node @opentelemetry/auto-instrumentations-node @opentelemetry/exporter-trace-otlp-http
```

```typescript
@@filename(instrumentation)
import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';

export const otelSdk = new NodeSDK({
  serviceName: 'orders-api',
  traceExporter: new OTLPTraceExporter(),
  instrumentations: [getNodeAutoInstrumentations()],
});

otelSdk.start();
```

`OTLPTraceExporter` membaca endpoint-nya dari `OTEL_EXPORTER_OTLP_ENDPOINT` dan secara bawaan menggunakan `http://localhost:4318`. Muat file tersebut sebelum hal lainnya, dengan cara yang sama seperti entry point tanpa kode:

```bash
# CommonJS
$ node --require ./dist/instrumentation.js dist/main.js

# ES modules
$ node --experimental-loader=@opentelemetry/instrumentation/hook.mjs \
  --import ./dist/instrumentation.js dist/main.js
```

Dalam build CommonJS, Anda dapat mengimpor file tersebut di baris paling pertama `main.ts`, sebelum `@nestjs/core` dan `AppModule` Anda. Dalam build ES module, dan untuk Express pada Nest 12, itu tidak cukup karena loader hook harus didaftarkan pada baris perintah.

SDK mengekspor span dalam batch. Untuk mengirim batch terakhir saat aplikasi berhenti, panggil `otelSdk.shutdown()` setelah Nest selesai dimatikan, misalnya dari hook `onApplicationShutdown()` dengan [shutdown hook](/fundamentals/lifecycle-events#penutupan-aplikasi) diaktifkan.

#### Apa yang direkam untuk Nest

Bundel auto-instrumentations merekam request HTTP masuk dan keluar (termasuk `fetch`), Express, dan driver basis data umum seperti `pg`, `mysql2`, `mongodb`, dan Mongoose. ORM yang dibangun di atas driver tersebut, seperti TypeORM, MikroORM, dan Drizzle, muncul melalui query yang dijalankannya.

Nest sendiri dicakup oleh `@opentelemetry/instrumentation-nestjs-core`, yang merupakan bagian dari bundel tersebut. Ia memancarkan tiga jenis span:

| Nama span                       | Tipe              | Cakupan                                        |
| ------------------------------- | ----------------- | ---------------------------------------------- |
| `Create Nest App`               | `app_creation`    | Panggilan `NestFactory.create()` saat startup  |
| `<ControllerName>.<memberName>` | `request_context` | Seluruh request, dari sudut pandang Nest       |
| `<memberName>`                  | `handler`         | Method controller yang menangani request       |

> warning **Peringatan** Pada saat penulisan, `@opentelemetry/instrumentation-nestjs-core` mendukung versi `@nestjs/core` di bawah 12. Pada NestJS 12, ketiga span di atas tidak direkam, dan sebuah trace hanya berisi span HTTP dan basis data. Periksa versi yang didukung package untuk rilis yang Anda instal.

Span berhenti di controller. Provider yang dipanggilnya - layanan, repository, serta guard, interceptor, dan pipe di sekitarnya - tidak di-trace secara otomatis, sehingga waktu yang dihabiskan dalam kode Anda sendiri muncul sebagai satu span yang tidak terbagi. Pada adapter Fastify, span tingkat route berasal dari `@fastify/otel`, yang dikelola oleh tim Fastify dan bukan bagian dari bundel auto-instrumentations.

#### Menambahkan span Anda sendiri

Untuk melihat ke dalam provider Anda, buat span dengan OpenTelemetry API. `startActiveSpan()` menjadikan span baru sebagai induk dari segala sesuatu yang berjalan di dalam callback, termasuk span basis data dan HTTP:

```typescript
@@filename(pricing.service)
import { Injectable } from '@nestjs/common';
import { SpanStatusCode, trace } from '@opentelemetry/api';

const tracer = trace.getTracer('orders-api');

@Injectable()
export class PricingService {
  async quote(cart: Cart) {
    return tracer.startActiveSpan('PricingService.quote', async (span) => {
      try {
        span.setAttribute('cart.items', cart.items.length);
        return await this.calculate(cart);
      } catch (error) {
        span.recordException(error as Error);
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    });
  }
}
```

Setiap span yang Anda mulai harus diakhiri, termasuk ketika pekerjaan gagal, yang merupakan fungsi dari blok `finally`. Package API aman untuk diimpor bahkan ketika tidak ada SDK yang berjalan: tanpanya, panggilan tersebut tidak melakukan apa pun.

Inilah pekerjaan yang dilakukan NestJS Observe untuk Anda: dengan SDK-nya terinstal, setiap method provider sudah menjadi sebuah span, dan API manual hanya diperlukan untuk kode yang bukan method provider.
