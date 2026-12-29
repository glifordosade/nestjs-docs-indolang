### Transporter kustom

Nest menyediakan beragam **transporter** bawaan, serta API untuk membangun strategi transport kustom.
Transporter memungkinkan Anda menghubungkan komponen melalui jaringan menggunakan lapisan komunikasi yang dapat dipasang-lepas dan protokol pesan tingkat aplikasi yang sederhana (lihat [artikel lengkapnya](https://dev.to/nestjs/integrate-nestjs-with-external-services-using-microservice-transporters-part-1-p3)).

> info **Petunjuk** Membangun microservice dengan Nest tidak berarti Anda harus menggunakan package `@nestjs/microservices`. Misalnya, jika Anda ingin berkomunikasi dengan layanan eksternal (contohnya microservice lain yang ditulis dalam bahasa berbeda), Anda mungkin tidak memerlukan seluruh fitur yang disediakan oleh library `@nestjs/microservices`.
> Jika Anda tidak memerlukan decorator yang memungkinkan Anda mendefinisikan subscriber secara deklaratif (`@EventPattern` atau `@MessagePattern`), menjalankan [aplikasi mandiri](/standalone-applications) serta mengelola koneksi dan langganan saluran secara manual sudah cukup untuk sebagian besar kasus penggunaan, dan memberi Anda lebih banyak fleksibilitas.

Dengan transporter kustom, Anda dapat mengintegrasikan sistem perpesanan atau protokol apa pun (termasuk Google Cloud Pub/Sub, Amazon Kinesis, dan lainnya), atau memperluas transporter yang sudah ada dengan fitur tambahan (misalnya [QoS](https://github.com/mqttjs/MQTT.js/blob/master/README.md#qos) untuk MQTT).

> info **Petunjuk** Untuk memahami lebih baik cara kerja microservice Nest dan bagaimana Anda dapat memperluas kemampuan transporter yang ada, kami menyarankan Anda membaca seri artikel [NestJS Microservices in Action](https://dev.to/johnbiundo/series/4724) dan [Advanced NestJS Microservices](https://dev.to/nestjs/part-1-introduction-and-setup-1a2l).

#### Membuat strategi

Pertama, mari kita definisikan sebuah class yang merepresentasikan transporter kustom kita:

```typescript
import { CustomTransportStrategy, Server } from '@nestjs/microservices';

class GoogleCloudPubSubServer
  extends Server
  implements CustomTransportStrategy
{
  /**
   * Triggered when you run "app.listen()".
   */
  listen(callback: () => void) {
    callback();
  }

  /**
   * Triggered on application shutdown.
   */
  close() {}

  /**
   * You can ignore this method if you don't want transporter users
   * to be able to register event listeners. Most custom implementations
   * will not need this.
   */
  on(event: string, callback: Function) {
    throw new Error('Method not implemented.');
  }

  /**
   * You can ignore this method if you don't want transporter users
   * to be able to retrieve the underlying native server. Most custom implementations
   * will not need this.
   */
  unwrap<T = never>(): T {
    throw new Error('Method not implemented.');
  }
}
```

> warning **Peringatan** Bab ini tidak mengimplementasikan server Google Cloud Pub/Sub berfitur lengkap, karena hal tersebut mengharuskan kita membahas detail teknis yang spesifik untuk transporter.

Pada contoh di atas, kita mendeklarasikan class `GoogleCloudPubSubServer` dan menyediakan method `listen()` dan `close()` yang diwajibkan oleh interface `CustomTransportStrategy`.
Class kita juga mewarisi class `Server` dari package `@nestjs/microservices`, yang menyediakan beberapa method berguna, seperti yang digunakan oleh runtime Nest untuk mendaftarkan message handler. Sebagai alternatif, untuk memperluas kemampuan strategi transport yang sudah ada, Anda dapat mewarisi class server yang sesuai, misalnya `ServerRedis`.
Sesuai konvensi, kita menambahkan akhiran `"Server"` pada nama class, karena class tersebut bertanggung jawab untuk berlangganan pesan dan event (serta meresponsnya, jika diperlukan).

Dengan ini, kita dapat menggunakan strategi kustom kita alih-alih transporter bawaan:

```typescript
const app = await NestFactory.createMicroservice<MicroserviceOptions>(
  AppModule,
  {
    strategy: new GoogleCloudPubSubServer(),
  },
);
```

Alih-alih meneruskan objek opsi transporter biasa dengan property `transport` dan `options`, kita meneruskan satu property, yaitu `strategy`, yang nilainya berupa instance dari class transporter kustom kita.

Kembali ke class `GoogleCloudPubSubServer`. Dalam aplikasi dunia nyata, method `listen()` akan membuat koneksi ke message broker atau layanan eksternal dan mendaftarkan subscriber atau mendengarkan saluran tertentu (dan method teardown `close()` akan menghapus langganan serta menutup koneksi).
Karena hal ini memerlukan pemahaman yang baik mengenai cara microservice Nest saling berkomunikasi, kami menyarankan Anda membaca [seri artikel Advanced NestJS Microservices](https://dev.to/nestjs/part-1-introduction-and-setup-1a2l).
Sebagai gantinya, bab ini berfokus pada kemampuan yang disediakan oleh class `Server` dan cara Anda menggunakannya untuk membangun strategi kustom.

Sebagai contoh, katakanlah message handler berikut didefinisikan di suatu tempat dalam aplikasi kita:

```typescript
@MessagePattern('echo')
echo(@Payload() data: object) {
  return data;
}
```

Runtime Nest mendaftarkan message handler ini secara otomatis. Dengan class `Server`, Anda dapat melihat pola pesan mana saja yang telah didaftarkan, serta mengakses dan mengeksekusi method yang ditetapkan padanya.
Untuk menguji hal ini, mari kita tambahkan pemanggilan `console.log` di dalam method `listen()`, sebelum fungsi `callback` dipanggil:

```typescript
listen(callback: () => void) {
  console.log(this.messageHandlers);
  callback();
}
```

Setelah aplikasi Anda dimulai ulang, Anda akan melihat log berikut di terminal Anda:

```text
Map(1) {
  'echo' => [AsyncFunction (anonymous)] { isEventHandler: false, extras: {} }
}
```

> info **Petunjuk** Dengan decorator `@EventPattern`, Anda akan melihat output yang sama, tetapi dengan property `isEventHandler` bernilai `true`.

Property `messageHandlers` adalah sebuah `Map` dari semua handler pesan (dan event), dengan pola sebagai kuncinya.
Anda dapat menggunakan sebuah kunci (misalnya `"echo"`) untuk mendapatkan referensi ke message handler:

```typescript
async listen(callback: () => void) {
  const echoHandler = this.messageHandlers.get('echo');
  console.log(await echoHandler('Hello world!'));
  callback();
}
```

Ketika kita mengeksekusi `echoHandler` dengan string sembarang sebagai argumen (di sini `"Hello world!"`), kita seharusnya melihatnya di konsol:

```text
Hello world!
```

Ini berarti method handler kita telah dieksekusi dengan benar.

Saat Anda menggunakan `CustomTransportStrategy` dengan [interceptor](/interceptors), handler akan dibungkus dalam stream RxJS. Ini berarti Anda perlu berlangganan (subscribe) padanya untuk mengeksekusi logika dasar stream tersebut (misalnya untuk melanjutkan ke logika controller setelah interceptor dijalankan).

Sebagai contoh:

```typescript
async listen(callback: () => void) {
  const echoHandler = this.messageHandlers.get('echo');
  const streamOrResult = await echoHandler('Hello World');
  if (isObservable(streamOrResult)) {
    streamOrResult.subscribe();
  }
  callback();
}
```

#### Melaporkan error event handler

Sebuah event handler tidak memiliki stream response, sehingga error yang dilempar di dalamnya tidak memiliki tujuan. Sebagai gantinya, Nest akan mencatatnya ke log, tetapi hanya setelah exception filter Anda dijalankan. Jika salah satu filter Anda cocok dengan exception tersebut, filter itulah satu-satunya pelapor.

Beberapa transporter menunggu (await) event stream sendiri dan menyerahkan kegagalan tersebut ke library client mereka, yang kemudian melaporkannya. `ServerKafka` melakukan hal ini: `kafkajs` mencatat penolakan tersebut, sehingga laporan kedua dari Nest akan menduplikasinya. Atur `propagatesEventHandlerErrors` ke `true` dalam kasus tersebut:

```typescript
class GoogleCloudPubSubServer
  extends Server
  implements CustomTransportStrategy
{
  /**
   * The client library reports an event handler failure, so Nest must not
   * log it a second time.
   */
  public override readonly propagatesEventHandlerErrors = true;
}
```

Nilai bawaannya adalah `false`, yang cocok untuk transporter yang menggunakan `handleEvent` bawaan (yang diwarisi). Tidak ada yang berlangganan ke event stream di sana, sehingga Nest adalah satu-satunya pihak yang dapat melaporkan kegagalan tersebut.

#### Client proxy

Seperti yang disebutkan di bagian pertama, Anda tidak harus menggunakan package `@nestjs/microservices` untuk membuat microservice. Namun, jika Anda menggunakannya dan perlu mengintegrasikan strategi kustom, Anda juga perlu menyediakan class "client".

> info **Petunjuk** Mengimplementasikan class client berfitur lengkap yang kompatibel dengan semua fitur `@nestjs/microservices` (misalnya streaming) memerlukan pemahaman yang baik tentang teknik komunikasi yang digunakan oleh framework. Untuk mempelajari lebih lanjut, lihat [artikel komponen client dasar](https://dev.to/nestjs/part-4-basic-client-component-16f9).

Untuk berkomunikasi dengan layanan eksternal dan mempublikasikan pesan (atau memancarkan event), Anda dapat menggunakan package SDK spesifik library atau mengimplementasikan class client kustom yang mewarisi `ClientProxy`:

```typescript
import { ClientProxy, ReadPacket, WritePacket } from '@nestjs/microservices';

class GoogleCloudPubSubClient extends ClientProxy {
  async connect(): Promise<any> {}
  async close() {}
  async dispatchEvent(packet: ReadPacket<any>): Promise<any> {}
  publish(
    packet: ReadPacket<any>,
    callback: (packet: WritePacket<any>) => void,
  ): () => void {}
  unwrap<T = never>(): T {
    throw new Error('Method not implemented.');
  }
}
```

> warning **Peringatan** Bab ini tidak mengimplementasikan client Google Cloud Pub/Sub berfitur lengkap, karena hal tersebut mengharuskan kita membahas detail teknis yang spesifik untuk transporter.

Class `ClientProxy` mengharuskan Anda mengimplementasikan method untuk membuat dan menutup koneksi, serta untuk mempublikasikan pesan (`publish()`) dan event (`dispatchEvent()`).
Jika Anda tidak perlu mendukung gaya komunikasi request-response, Anda dapat membiarkan method `publish()` kosong. Demikian pula, jika Anda tidak perlu mendukung komunikasi berbasis event, biarkan method `dispatchEvent()` kosong.

Untuk mengamati method mana yang berjalan dan kapan, mari kita tambahkan beberapa pemanggilan `console.log`:

```typescript
class GoogleCloudPubSubClient extends ClientProxy {
  async connect(): Promise<any> {
    console.log('connect');
  }

  async close() {
    console.log('close');
  }

  async dispatchEvent(packet: ReadPacket<any>): Promise<any> {
    return console.log('event to dispatch: ', packet);
  }

  publish(
    packet: ReadPacket<any>,
    callback: (packet: WritePacket<any>) => void,
  ): () => void {
    console.log('message:', packet);

    // In a real-world application, the "callback" function should be executed
    // with the payload sent back from the responder. Here, we simulate a response
    // (after a 5-second delay) by passing back the same "data" we originally sent.
    //
    // The "isDisposed" flag on the WritePacket signals that no further data is
    // expected. If it's omitted or false, the data is emitted to the Observable.
    setTimeout(() => callback({ 
      response: packet.data,
      isDisposed: true,
    }), 5000);

    return () => console.log('teardown');
  }

  unwrap<T = never>(): T {
    throw new Error('Method not implemented.');
  }
}
```

Dengan ini, mari kita buat instance dari class `GoogleCloudPubSubClient` dan panggil method `send()` (yang mungkin sudah Anda lihat di bab-bab sebelumnya), sambil berlangganan pada stream observable yang dikembalikan:

```typescript
const googlePubSubClient = new GoogleCloudPubSubClient();
googlePubSubClient
  .send('pattern', 'Hello world!')
  .subscribe((response) => console.log(response));
```

Anda seharusnya melihat output berikut di terminal Anda:

```typescript
connect
message: { pattern: 'pattern', data: 'Hello world!' }
Hello world! // <-- after 5 seconds
```

Untuk menguji apakah fungsi teardown (yang dikembalikan oleh method `publish()` kita) berjalan, mari kita terapkan operator `timeout` pada stream, diatur ke 2 detik agar melempar error sebelum `setTimeout` kita memanggil fungsi `callback`:

```typescript
const googlePubSubClient = new GoogleCloudPubSubClient();
googlePubSubClient
  .send('pattern', 'Hello world!')
  .pipe(timeout(2000))
  .subscribe({
    next: (response) => console.log(response),
    error: (error) => console.error(error.message),
  });
```

> info **Petunjuk** Operator `timeout` diimpor dari package `rxjs/operators`.

Dengan operator `timeout` diterapkan, output terminal Anda seharusnya terlihat seperti berikut:

```typescript
connect
message: { pattern: 'pattern', data: 'Hello world!' }
teardown // <-- teardown
Timeout has occurred
```

Untuk mengirimkan event (alih-alih mengirim pesan), gunakan method `emit()`:

```typescript
googlePubSubClient.emit('event', 'Hello world!');
```

Anda seharusnya melihat hasil berikut di konsol:

```typescript
connect
event to dispatch:  { pattern: 'event', data: 'Hello world!' }
```

#### Serialisasi pesan

Untuk menambahkan logika kustom di sekitar serialisasi response di sisi client, gunakan class kustom yang mewarisi class `ClientProxy` atau salah satu class turunannya. Untuk memodifikasi response yang berhasil, override method `serializeResponse()`; untuk memodifikasi error apa pun yang melewati client ini, override method `serializeError()`. Untuk menggunakan class kustom ini, teruskan class itu sendiri ke method `ClientsModule.register()` menggunakan property `customClass`. Di bawah ini adalah contoh `ClientProxy` kustom yang menserialisasi setiap error menjadi `RpcException`.

```typescript
@@filename(error-handling.proxy)
import { ClientTCP, RpcException } from '@nestjs/microservices';

class ErrorHandlingProxy extends ClientTCP {
  serializeError(err: Error) {
    return new RpcException(err);
  }
}
```

Kemudian gunakan di dalam `ClientsModule`:

```typescript
@@filename(app.module)
@Module({
  imports: [
    ClientsModule.register([{
      name: 'CustomProxy',
      customClass: ErrorHandlingProxy,
    }]),
  ]
})
export class AppModule {}
```

> info **Petunjuk** Anda meneruskan class itu sendiri ke `customClass`, bukan instance dari class tersebut. Nest membuatkan instance untuk Anda dan meneruskan opsi apa pun yang diberikan di property `options` ke `ClientProxy` yang baru.
