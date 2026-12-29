### gRPC

[gRPC](https://github.com/grpc/grpc-node) adalah framework RPC modern, open source, dan berkinerja tinggi yang dapat berjalan di lingkungan mana pun. gRPC menghubungkan layanan di dalam dan lintas pusat data, dengan dukungan yang dapat dipasang (pluggable) untuk load balancing, tracing, pemeriksaan kesehatan (health checking), dan autentikasi.

Seperti banyak sistem RPC lainnya, gRPC didasarkan pada pendefinisian layanan dalam bentuk fungsi (method) yang dapat dipanggil dari jarak jauh. Untuk setiap method, Anda mendefinisikan parameter dan tipe kembalian. Layanan, parameter, dan tipe kembalian didefinisikan dalam berkas `.proto` menggunakan mekanisme <a href="https://protobuf.dev">protocol buffers</a> yang bersifat open source dan netral bahasa dari Google.

Dengan transporter gRPC, Nest menggunakan berkas `.proto` untuk mengikat klien dan server secara dinamis, yang membuat panggilan prosedur jarak jauh mudah diimplementasikan serta melakukan serialisasi dan deserialisasi data terstruktur secara otomatis.

#### Instalasi

Untuk mulai membangun microservice berbasis gRPC, pertama-tama instal package yang diperlukan:

```bash
$ npm i --save @grpc/grpc-js @grpc/proto-loader
```

#### Gambaran Umum

Seperti implementasi transport layer microservice Nest lainnya, Anda memilih transporter gRPC menggunakan property `transport` dari objek opsi yang diteruskan ke method `createMicroservice()`. Pada contoh berikut, kita akan menyiapkan layanan hero. Property `options` menyediakan metadata tentang layanan tersebut; property-property-nya dijelaskan di [Opsi](/microservices/grpc#opsi) di bawah.

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.GRPC,
  options: {
    package: 'hero',
    protoPath: join(import.meta.dirname, 'hero/hero.proto'),
  },
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.GRPC,
  options: {
    package: 'hero',
    protoPath: join(import.meta.dirname, 'hero/hero.proto'),
  },
});
```

> info **Petunjuk** Fungsi `join()` diimpor dari package `path`, dan enum `Transport` dari package `@nestjs/microservices`.

Di berkas `nest-cli.json`, tambahkan property `assets` untuk mendistribusikan berkas non-TypeScript, dan `watchAssets` untuk memantau semua aset non-TypeScript. Dalam hal ini, kita ingin berkas `.proto` disalin ke folder `dist` secara otomatis.

```json
{
  "compilerOptions": {
    "assets": ["**/*.proto"],
    "watchAssets": true
  }
}
```

#### Opsi

Objek opsi transporter <strong>gRPC</strong> mengekspos property berikut.

<table>
  <tr>
    <td><code>package</code></td>
    <td>Nama package Protobuf (cocok dengan pengaturan <code>package</code> di berkas <code>.proto</code>). Juga menerima array nama package. Wajib</td>
  </tr>
  <tr>
    <td><code>protoPath</code></td>
    <td>
      Path absolut (atau relatif terhadap direktori kerja saat ini) ke berkas
      <code>.proto</code>, atau array path. Wajib kecuali Anda meneruskan <code>packageDefinition</code> yang telah dimuat sebelumnya
    </td>
  </tr>
  <tr>
    <td><code>url</code></td>
    <td>URL koneksi. String dalam format <code>ip address/dns name:port</code> (mis., <code>'0.0.0.0:50051'</code> untuk server Docker) yang mendefinisikan alamat dan port tempat transporter membangun koneksi. Opsional. Bawaan adalah <code>'localhost:5000'</code></td>
  </tr>
  <tr>
    <td><code>protoLoader</code></td>
    <td>Nama package NPM untuk utilitas pemuat berkas <code>.proto</code>. Opsional. Bawaan adalah <code>'@grpc/proto-loader'</code></td>
  </tr>
  <tr>
    <td><code>loader</code></td>
    <td>
      Opsi <code>@grpc/proto-loader</code>, yang mengontrol bagaimana berkas <code>.proto</code> dimuat. Opsional. Lihat
      <a
        href="https://github.com/grpc/grpc-node/blob/master/packages/proto-loader/README.md"
        rel="nofollow"
        target="_blank"
        >README proto-loader</a
      > untuk detailnya
    </td>
  </tr>
  <tr>
    <td><code>credentials</code></td>
    <td>
      Kredensial server (kredensial channel saat digunakan oleh klien). Opsional. Bawaan adalah kredensial tidak aman (insecure). Lihat <a
        href="https://grpc.io/grpc/node/grpc.ServerCredentials.html"
        rel="nofollow"
        target="_blank"
        >referensi <code>ServerCredentials</code></a
      >
    </td>
  </tr>
  <tr>
    <td><code>maxPendingResponses</code></td>
    <td>Jumlah maksimum response dari panggilan streaming yang boleh menunggu klien yang tidak membacanya. Begitu lebih banyak yang menunggu, panggilan gagal dengan <code>RESOURCE_EXHAUSTED</code> dan <code>Observable</code> milik handler di-unsubscribe. Response yang dipancarkan handler sekaligus sementara kliennya tetap mengikuti, seperti hasil yang dikembalikan dengan <code>from(rows)</code>, tidak dihitung. Hanya berlaku untuk server. Opsional. Atur ke <code>0</code> untuk menonaktifkan. Nilai yang bukan angka, seperti <code>NaN</code> yang dihasilkan <code>Number()</code> dari variabel lingkungan yang belum diatur, akan menggunakan nilai bawaan. Bawaan adalah <code>1000</code></td>
  </tr>
  <tr>
    <td><code>gracefulShutdown</code></td>
    <td>Mengaktifkan graceful shutdown. Saat diaktifkan, menutup server akan menghentikannya menerima panggilan baru dan menunggu panggilan yang sedang berlangsung selesai, maksimal selama <code>gracePeriod</code>, sebelum membatalkan panggilan yang masih berjalan. Saat dinonaktifkan, menutup server langsung membatalkan panggilan yang sedang berlangsung. Hanya berlaku untuk server. Opsional. Bawaan adalah <code>false</code></td>
  </tr>
  <tr>
    <td><code>gracePeriod</code></td>
    <td>Waktu terlama dalam milidetik untuk menunggu panggilan yang sedang berlangsung saat <code>gracefulShutdown</code> diaktifkan. Server akan tertutup lebih cepat jika panggilan selesai sebelumnya. Atur ke <code>0</code> untuk langsung membatalkan panggilan. Hanya berlaku untuk server. Opsional. Bawaan adalah <code>10000</code></td>
  </tr>
</table>

> info **Petunjuk** Panggilan streaming yang tidak pernah berakhir tetap dianggap sedang berlangsung, sehingga menutup server dengan `gracefulShutdown` akan memakan seluruh waktu `gracePeriod` sebelum panggilan tersebut dibatalkan.

#### Contoh layanan gRPC

Mari kita definisikan contoh layanan gRPC bernama `HeroesService`. Pada objek `options` di atas, property `protoPath` mengatur path ke berkas definisi `hero.proto`. Berkas `hero.proto` disusun menggunakan <a href="https://developers.google.com/protocol-buffers">protocol buffers</a>:

```typescript
// hero/hero.proto
syntax = "proto3";

package hero;

service HeroesService {
  rpc FindOne (HeroById) returns (Hero) {}
}

message HeroById {
  int32 id = 1;
}

message Hero {
  int32 id = 1;
  string name = 2;
}
```

`HeroesService` mengekspos method `FindOne()`. Method ini mengharapkan argumen input bertipe `HeroById` dan mengembalikan pesan `Hero` (protocol buffers menggunakan elemen `message` untuk mendefinisikan tipe parameter maupun tipe kembalian).

Selanjutnya, implementasikan layanan tersebut. Untuk mendefinisikan handler yang memenuhi definisi ini, gunakan decorator `@GrpcMethod()` di dalam controller, seperti ditunjukkan di bawah. Decorator ini menyediakan metadata yang diperlukan untuk mendeklarasikan sebuah method sebagai method layanan gRPC.

> info **Petunjuk** Decorator `@MessagePattern()` (lihat [request-response](/microservices/basics#request-response)) yang diperkenalkan di bab microservice sebelumnya tidak digunakan pada microservice berbasis gRPC. Decorator `@GrpcMethod()` menggantikan posisinya.

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesController {
  @GrpcMethod('HeroesService', 'FindOne')
  findOne(data: HeroById, metadata: Metadata, call: ServerUnaryCall<any, any>): Hero {
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];
    return items.find(({ id }) => id === data.id);
  }
}
@@switch
@Controller()
export class HeroesController {
  @GrpcMethod('HeroesService', 'FindOne')
  findOne(data, metadata, call) {
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];
    return items.find(({ id }) => id === data.id);
  }
}
```

> info **Petunjuk** Decorator `@GrpcMethod()` diimpor dari package `@nestjs/microservices`, sedangkan `Metadata` dan `ServerUnaryCall` diimpor dari package `@grpc/grpc-js`.

Decorator ini menerima dua argumen. Yang pertama adalah nama layanan (mis., `'HeroesService'`), yang sesuai dengan definisi layanan `HeroesService` di `hero.proto`. Yang kedua (string `'FindOne'`) sesuai dengan method rpc `FindOne()` yang didefinisikan di dalam `HeroesService` pada `hero.proto`.

Method handler `findOne()` menerima tiga argumen: `data` yang diteruskan dari pemanggil, `metadata` yang menyimpan metadata request gRPC, dan objek `call`, yang mengekspos anggota seperti `sendMetadata()` untuk mengirim metadata ke klien.

Kedua argumen decorator `@GrpcMethod()` bersifat opsional. Jika Anda menghilangkan argumen kedua (mis., `'FindOne'`), Nest mengasosiasikan handler dengan method rpc `.proto` yang namanya cocok dengan nama handler dengan huruf pertamanya dikapitalisasi (mis., handler `findOne` diasosiasikan dengan definisi rpc `FindOne`), seperti ditunjukkan di bawah.

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesController {
  @GrpcMethod('HeroesService')
  findOne(data: HeroById, metadata: Metadata, call: ServerUnaryCall<any, any>): Hero {
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];
    return items.find(({ id }) => id === data.id);
  }
}
@@switch
@Controller()
export class HeroesController {
  @GrpcMethod('HeroesService')
  findOne(data, metadata, call) {
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];
    return items.find(({ id }) => id === data.id);
  }
}
```

Anda juga dapat menghilangkan argumen pertama `@GrpcMethod()`. Dalam hal ini, Nest mengasosiasikan handler dengan definisi layanan di berkas `.proto` berdasarkan nama **class** tempat handler didefinisikan. Misalnya, pada kode berikut, class `HeroesService` mengasosiasikan method handler-nya dengan definisi layanan `HeroesService` di `hero.proto` karena namanya cocok.

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesService {
  @GrpcMethod()
  findOne(data: HeroById, metadata: Metadata, call: ServerUnaryCall<any, any>): Hero {
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];
    return items.find(({ id }) => id === data.id);
  }
}
@@switch
@Controller()
export class HeroesService {
  @GrpcMethod()
  findOne(data, metadata, call) {
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];
    return items.find(({ id }) => id === data.id);
  }
}
```

#### Klien

Aplikasi Nest dapat bertindak sebagai klien gRPC, mengonsumsi layanan yang didefinisikan dalam berkas `.proto`. Anda mengakses layanan jarak jauh melalui objek `ClientGrpc`, yang dapat diperoleh dengan beberapa cara.

Teknik yang direkomendasikan adalah mengimpor `ClientsModule`. Gunakan method `register()`-nya untuk mengikat satu package layanan yang didefinisikan dalam berkas `.proto` ke sebuah token injeksi, dan untuk mengonfigurasi layanan tersebut. Property `name` adalah token injeksi. Untuk layanan gRPC, gunakan `transport: Transport.GRPC`. Property `options` adalah objek dengan property yang sama seperti yang dijelaskan di [Opsi](/microservices/grpc#opsi) di atas.

```typescript
imports: [
  ClientsModule.register([
    {
      name: 'HERO_PACKAGE',
      transport: Transport.GRPC,
      options: {
        package: 'hero',
        protoPath: join(import.meta.dirname, 'hero/hero.proto'),
      },
    },
  ]),
];
```

> info **Petunjuk** Method `register()` menerima array objek. Untuk mendaftarkan beberapa package, sediakan daftar objek registrasi yang dipisahkan koma.

Setelah terdaftar, injeksikan objek `ClientGrpc` yang telah dikonfigurasi dengan `@Inject()`. Kemudian gunakan method `getService()` milik objek `ClientGrpc` untuk mengambil instance layanan, seperti ditunjukkan di bawah.

```typescript
@Injectable()
export class AppService implements OnModuleInit {
  private heroesService: HeroesService;

  constructor(@Inject('HERO_PACKAGE') private client: ClientGrpc) {}

  onModuleInit() {
    this.heroesService = this.client.getService<HeroesService>('HeroesService');
  }

  getHero(): Observable<Hero> {
    return this.heroesService.findOne({ id: 1 });
  }
}
```

> error **Peringatan** Klien gRPC tidak mengirimkan field yang mengandung garis bawah (`_`) dalam namanya kecuali opsi `keepCase` diatur ke `true` pada konfigurasi proto loader (`options.loader.keepCase` di konfigurasi transporter microservice).

Ini sedikit berbeda dari teknik yang digunakan dengan transporter microservice lainnya. Alih-alih class `ClientProxy`, Anda menggunakan class `ClientGrpc`, yang menyediakan method `getService()`. Method generik `getService()` menerima nama layanan sebagai argumen dan mengembalikan instance-nya (jika tersedia).

Sebagai alternatif, Anda dapat menggunakan decorator `@Client()` untuk menginstansiasi objek `ClientGrpc`, sebagai berikut:

```typescript
@Injectable()
export class AppService implements OnModuleInit {
  @Client({
    transport: Transport.GRPC,
    options: {
      package: 'hero',
      protoPath: join(import.meta.dirname, 'hero/hero.proto'),
    },
  })
  client: ClientGrpc;

  private heroesService: HeroesService;

  onModuleInit() {
    this.heroesService = this.client.getService<HeroesService>('HeroesService');
  }

  getHero(): Observable<Hero> {
    return this.heroesService.findOne({ id: 1 });
  }
}
```

Terakhir, untuk skenario yang lebih kompleks, Anda dapat menginjeksikan klien yang dikonfigurasi secara dinamis menggunakan class `ClientProxyFactory`, seperti yang dijelaskan di [bagian klien pada gambaran umum microservice](/microservices/basics#klien-class-produser).

Pada setiap kasus, Anda berakhir dengan referensi ke objek proxy `HeroesService`, yang mengekspos sekumpulan method yang sama dengan yang didefinisikan dalam berkas `.proto`. Saat Anda memanggil objek proxy ini (yaitu, `heroesService`), gRPC melakukan serialisasi request, meneruskannya ke sistem jarak jauh, mengembalikan response, dan melakukan deserialisasi response. Karena gRPC melindungi Anda dari detail komunikasi jaringan ini, `heroesService` terlihat dan berperilaku seperti provider lokal.

Semua method layanan menggunakan **lower camel case**, mengikuti konvensi alami bahasa ini. Misalnya, meskipun definisi `HeroesService` di berkas `.proto` berisi fungsi `FindOne()`, instance `heroesService` menyediakan method `findOne()`.

```typescript
interface Hero {
  id: number;
  name: string;
}

interface HeroesService {
  findOne(data: { id: number }): Observable<Hero>;
}
```

Handler juga dapat mengembalikan `Observable`, yang dalam hal ini nilai hasilnya dipancarkan hingga stream selesai.

```typescript
@@filename(heroes.controller)
@Get()
call(): Observable<Hero> {
  return this.heroesService.findOne({ id: 1 });
}
@@switch
@Get()
call() {
  return this.heroesService.findOne({ id: 1 });
}
```

Untuk mengirim metadata gRPC bersama request, teruskan argumen kedua, sebagai berikut:

```typescript
call(): Observable<Hero> {
  const metadata = new Metadata();
  metadata.add('Set-Cookie', 'yummy_cookie=choco');

  return this.heroesService.findOne({ id: 1 }, metadata);
}
```

> info **Petunjuk** Class `Metadata` diimpor dari package `@grpc/grpc-js`.

Hal ini mengharuskan pembaruan interface `HeroesService` yang didefinisikan sebelumnya agar menerima argumen kedua.

#### Penanganan exception

Handler gRPC dapat melempar `RpcException`, tetapi `RpcException` biasa tidak membawa kode status gRPC, sehingga client menerima `UNKNOWN` untuk setiap kegagalan. Mulai NestJS v12, package `@nestjs/microservices` menyertakan exception gRPC khusus dan `GrpcExceptionFilter` yang memetakannya ke objek error gRPC yang sesuai.

Lempar salah satu exception khusus status dari handler Anda:

```typescript
@@filename(heroes.controller)
import { GrpcAlreadyExistsException } from '@nestjs/microservices';

@GrpcMethod('HeroesService')
create(data: Hero): Hero {
  if (this.heroes.has(data.id)) {
    throw new GrpcAlreadyExistsException('Hero already exists');
  }
  return this.heroes.add(data);
}
```

Kemudian daftarkan filter tersebut agar exception tersebut diserialisasi menjadi error gRPC:

```typescript
@@filename(main)
import { GrpcExceptionFilter } from '@nestjs/microservices';

const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.GRPC,
  options: {
    package: 'hero',
    protoPath: join(import.meta.dirname, 'hero/hero.proto'),
  },
});
app.useGlobalFilters(new GrpcExceptionFilter());
```

Dengan filter tersebut aktif, client menerima `ALREADY_EXISTS` alih-alih `UNKNOWN`.

Anda juga dapat menggunakan `GrpcException` generik dan meneruskan status secara eksplisit:

```typescript
import { GrpcException, GrpcStatus } from '@nestjs/microservices';

throw new GrpcException('Rate limit exceeded', GrpcStatus.RESOURCE_EXHAUSTED);
```

Class exception khusus status berikut tersedia. Masing-masing sesuai dengan anggota enum `GrpcStatus`:

<table>
  <tr>
    <td><code>GrpcCancelledException</code></td>
    <td><code>GrpcUnknownException</code></td>
    <td><code>GrpcInvalidArgumentException</code></td>
    <td><code>GrpcDeadlineExceededException</code></td>
  </tr>
  <tr>
    <td><code>GrpcNotFoundException</code></td>
    <td><code>GrpcAlreadyExistsException</code></td>
    <td><code>GrpcPermissionDeniedException</code></td>
    <td><code>GrpcResourceExhaustedException</code></td>
  </tr>
  <tr>
    <td><code>GrpcFailedPreconditionException</code></td>
    <td><code>GrpcAbortedException</code></td>
    <td><code>GrpcOutOfRangeException</code></td>
    <td><code>GrpcUnimplementedException</code></td>
  </tr>
  <tr>
    <td><code>GrpcInternalException</code></td>
    <td><code>GrpcUnavailableException</code></td>
    <td><code>GrpcDataLossException</code></td>
    <td><code>GrpcUnauthenticatedException</code></td>
  </tr>
</table>

> info **Petunjuk** `GrpcExceptionFilter` juga menangani `RpcException`. Jika objek error yang diteruskan ke constructor `RpcException` membawa property `code` atau `status` numerik, nilai tersebut digunakan sebagai status gRPC; jika tidak, error dilaporkan sebagai `UNKNOWN`. Exception lain apa pun dilaporkan sebagai `UNKNOWN` dengan pesan generik.

#### Contoh

Contoh yang berfungsi tersedia di [contoh gRPC](https://github.com/nestjs/nest/tree/master/sample/04-grpc) pada repositori NestJS.

#### Refleksi gRPC

[Spesifikasi Refleksi Server gRPC](https://grpc.io/docs/guides/reflection/#overview) adalah standar yang memungkinkan client gRPC meminta detail tentang API yang diekspos server, mirip dengan mengekspos dokumen OpenAPI untuk REST API. Hal ini mempermudah penggunaan alat debugging seperti grpc-ui atau Postman.

Untuk menambahkan dukungan refleksi gRPC ke server Anda, instal terlebih dahulu package implementasinya:

```bash
$ npm i --save @grpc/reflection
```

Kemudian kaitkan ke server gRPC menggunakan hook `onLoadPackageDefinition` di opsi server gRPC Anda, sebagai berikut:

```typescript
@@filename(main)
import { ReflectionService } from '@grpc/reflection';

const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.GRPC,
  options: {
    package: 'hero',
    protoPath: join(import.meta.dirname, 'hero/hero.proto'),
    onLoadPackageDefinition: (pkg, server) => {
      new ReflectionService(pkg).addToServer(server);
    },
  },
});
```

Server Anda sekarang merespons request refleksi untuk detail API.

#### Streaming gRPC

gRPC mendukung koneksi jangka panjang, yang secara konvensional dikenal sebagai `streams`. Stream berguna untuk kasus seperti obrolan (chat), observasi, atau transfer data bertahap (chunked). Lihat [panduan konsep inti gRPC](https://grpc.io/docs/guides/concepts/) untuk detailnya.

Nest mendukung handler stream gRPC dalam dua cara:

- Handler RxJS `Subject` + `Observable`: berguna untuk menulis response langsung di dalam method controller, atau untuk meneruskannya ke consumer `Subject`/`Observable`
- Handler call stream gRPC murni: berguna untuk meneruskan panggilan ke executor yang menangani sisa dispatch untuk stream `Duplex` Node.js standar

<app-banner-enterprise></app-banner-enterprise>

#### Contoh streaming

Mari definisikan contoh service gRPC baru bernama `HelloService`. Berkas `hello.proto` disusun menggunakan <a href="https://developers.google.com/protocol-buffers">protocol buffers</a>:

```typescript
// hello/hello.proto
syntax = "proto3";

package hello;

service HelloService {
  rpc BidiHello(stream HelloRequest) returns (stream HelloResponse);
  rpc LotsOfGreetings(stream HelloRequest) returns (HelloResponse);
}

message HelloRequest {
  string greeting = 1;
}

message HelloResponse {
  string reply = 1;
}
```

> info **Petunjuk** `LotsOfGreetings` melakukan stream pada request tetapi mengembalikan satu response. Karena request-nya di-stream, ini tidak dapat diimplementasikan dengan `@GrpcMethod()`; gunakan `@GrpcStreamMethod()` (nilai terakhir yang dipancarkan oleh `Observable` yang dikembalikan akan dikirim sebagai response) atau `@GrpcStreamCall()` (merespons melalui callback), keduanya ditunjukkan di bawah ini.

Berdasarkan berkas `.proto` ini, definisikan interface `HelloService`:

```typescript
interface HelloService {
  bidiHello(upstream: Observable<HelloRequest>): Observable<HelloResponse>;
  lotsOfGreetings(
    upstream: Observable<HelloRequest>,
  ): Observable<HelloResponse>;
}

interface HelloRequest {
  greeting: string;
}

interface HelloResponse {
  reply: string;
}
```

> info **Petunjuk** Interface proto dapat dibuat secara otomatis oleh package [ts-proto](https://github.com/stephenh/ts-proto). Lihat [panduan NestJS ts-proto](https://github.com/stephenh/ts-proto/blob/main/NESTJS.markdown) untuk mempelajari lebih lanjut.

#### Strategi Subject

Decorator `@GrpcStreamMethod()` menyediakan parameter fungsi sebagai RxJS `Observable`, sehingga handler dapat menerima dan memproses banyak pesan.

```typescript
@GrpcStreamMethod()
bidiHello(messages: Observable<any>, metadata: Metadata, call: ServerDuplexStream<any, any>): Observable<any> {
  const subject = new Subject();

  const onNext = message => {
    console.log(message);
    subject.next({
      reply: 'Hello, world!'
    });
  };
  const onComplete = () => subject.complete();
  messages.subscribe({
    next: onNext,
    complete: onComplete,
  });


  return subject.asObservable();
}
```

> warning **Peringatan** Untuk mendukung interaksi full-duplex dengan decorator `@GrpcStreamMethod()`, method controller harus mengembalikan RxJS `Observable`.

> info **Petunjuk** Class `Metadata` dan interface `ServerDuplexStream` diimpor dari package `@grpc/grpc-js`.

Menurut definisi service di berkas `.proto`, method `BidiHello` melakukan stream request ke service. Untuk mengirim banyak pesan asynchronous ke stream dari client, gunakan RxJS `ReplaySubject`.

```typescript
const helloService = this.client.getService<HelloService>('HelloService');
const helloRequest$ = new ReplaySubject<HelloRequest>();

helloRequest$.next({ greeting: 'Hello (1)!' });
helloRequest$.next({ greeting: 'Hello (2)!' });
helloRequest$.complete();

return helloService.bidiHello(helloRequest$);
```

Pada contoh di atas, kita menulis dua pesan ke stream (panggilan `next()`) dan memberi tahu service bahwa kita selesai mengirim data (panggilan `complete()`).

#### Handler call stream

Ketika response method didefinisikan sebagai `stream`, decorator `@GrpcStreamCall()` menyediakan parameter fungsi sebagai `grpc.ServerDuplexStream`, yang mendukung method standar seperti `.on('data', callback)`, `.write(message)`, dan `.end()`. Lihat [referensi API Node.js gRPC](https://grpc.github.io/grpc/node/grpc-ClientDuplexStream.html) untuk daftar lengkap method.

Ketika response method bukan `stream`, decorator `@GrpcStreamCall()` menyediakan dua parameter fungsi: `grpc.ServerReadableStream` (lihat [referensi `ServerReadableStream`](https://grpc.github.io/grpc/node/grpc-ServerReadableStream.html)) dan `callback`.

Mari mulai dengan mengimplementasikan `BidiHello`, yang mendukung interaksi full-duplex.

```typescript
@GrpcStreamCall()
bidiHello(requestStream: any) {
  requestStream.on('data', message => {
    console.log(message);
    requestStream.write({
      reply: 'Hello, world!'
    });
  });
}
```

> info **Petunjuk** Decorator ini tidak mengharuskan handler mengembalikan apa pun. Anda menangani stream sebagaimana Anda menangani stream standar lainnya.

Pada contoh di atas, kita menggunakan method `write()` untuk menulis objek ke stream response. Callback yang diteruskan ke method `.on()` sebagai parameter kedua dipanggil setiap kali service menerima potongan data baru.

Selanjutnya, implementasikan method `LotsOfGreetings`.

```typescript
@GrpcStreamCall()
lotsOfGreetings(requestStream: any, callback: (err: unknown, value: HelloResponse) => void) {
  requestStream.on('data', message => {
    console.log(message);
  });
  requestStream.on('end', () => callback(null, { reply: 'Hello, world!' }));
}
```

Di sini, fungsi `callback` mengirim response setelah `requestStream` selesai diproses sepenuhnya.

#### Pemeriksaan kesehatan

Saat Anda menjalankan aplikasi gRPC di orkestrator seperti Kubernetes, orkestrator perlu mengetahui apakah aplikasi sedang berjalan dan sehat. [Spesifikasi Pemeriksaan Kesehatan gRPC](https://grpc.io/docs/guides/health-checking/) adalah standar yang memungkinkan server gRPC mengekspos status kesehatannya sehingga orkestrator dapat bertindak sesuai kondisi tersebut.

Untuk menambahkan dukungan pemeriksaan kesehatan gRPC, instal terlebih dahulu package [grpc-health-check](https://github.com/grpc/grpc-node/tree/master/packages/grpc-health-check):

```bash
$ npm i --save grpc-health-check
```

Kemudian kaitkan ke service gRPC menggunakan hook `onLoadPackageDefinition` di opsi server gRPC Anda, sebagai berikut. `protoPath` harus menyertakan berkas `.proto` pemeriksaan kesehatan sekaligus hero.

```typescript
@@filename(main)
import { HealthImplementation, protoPath as healthCheckProtoPath } from 'grpc-health-check';

const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.GRPC,
  options: {
    package: 'hero',
    protoPath: [
      healthCheckProtoPath,
      join(import.meta.dirname, 'hero/hero.proto'),
    ],
    onLoadPackageDefinition: (pkg, server) => {
      const healthImpl = new HealthImplementation({
        '': 'UNKNOWN',
      });

      healthImpl.addToServer(server);
      healthImpl.setStatus('', 'SERVING');
    },
  },
});
```

> info **Petunjuk** [gRPC health probe](https://github.com/grpc-ecosystem/grpc-health-probe) adalah CLI untuk menguji pemeriksaan kesehatan gRPC dalam lingkungan terkontainerisasi.

#### Metadata gRPC

Metadata adalah informasi tentang panggilan RPC tertentu dalam bentuk daftar pasangan key-value, di mana key berupa string dan value biasanya berupa string tetapi dapat juga berupa data biner. Metadata bersifat buram (opaque) bagi gRPC sendiri: ini memungkinkan client memberikan informasi yang terkait dengan panggilan kepada server, dan sebaliknya. Metadata dapat mencakup token autentikasi, pengidentifikasi request dan tag untuk tujuan pemantauan, serta informasi data seperti jumlah rekaman dalam suatu set data.

Untuk membaca metadata di dalam handler `@GrpcMethod()`, gunakan argumen kedua (`metadata`), yang bertipe `Metadata` (diimpor dari package `@grpc/grpc-js`).

Untuk mengirim metadata kembali dari handler, gunakan method `ServerUnaryCall#sendMetadata()` (pada argumen ketiga handler).

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesService {
  @GrpcMethod()
  findOne(data: HeroById, metadata: Metadata, call: ServerUnaryCall<any, any>): Hero {
    const serverMetadata = new Metadata();
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];

    serverMetadata.add('Set-Cookie', 'yummy_cookie=choco');
    call.sendMetadata(serverMetadata);

    return items.find(({ id }) => id === data.id);
  }
}
@@switch
@Controller()
export class HeroesService {
  @GrpcMethod()
  findOne(data, metadata, call) {
    const serverMetadata = new Metadata();
    const items = [
      { id: 1, name: 'John' },
      { id: 2, name: 'Doe' },
    ];

    serverMetadata.add('Set-Cookie', 'yummy_cookie=choco');
    call.sendMetadata(serverMetadata);

    return items.find(({ id }) => id === data.id);
  }
}
```

Demikian pula, untuk membaca metadata di dalam handler yang dianotasi dengan decorator `@GrpcStreamMethod()` (lihat [Strategi Subject](/microservices/grpc#strategi-subject)), gunakan argumen kedua (`metadata`), yang bertipe `Metadata` (diimpor dari package `@grpc/grpc-js`).

Untuk mengirim metadata kembali dari handler, gunakan method `ServerDuplexStream#sendMetadata()` (pada argumen ketiga handler).

Untuk membaca metadata dari dalam [handler call stream](/microservices/grpc#handler-call-stream) (handler yang dianotasi dengan decorator `@GrpcStreamCall()`), dengarkan event `metadata` pada referensi `requestStream`, sebagai berikut:

```typescript
requestStream.on('metadata', (metadata: Metadata) => {
  const meta = metadata.get('X-Meta');
});
```
