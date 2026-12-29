### Gateway

Sebagian besar konsep yang dibahas di bagian lain dokumentasi ini, seperti dependency injection, decorator, exception filter, pipe, guard, dan interceptor, berlaku sama pada gateway. Sedapat mungkin, Nest mengabstraksi detail implementasi sehingga komponen yang sama dapat berjalan di berbagai platform berbasis HTTP, WebSocket, dan microservice. Bagian ini membahas aspek-aspek Nest yang khusus untuk WebSocket.

> info **Petunjuk** Untuk backend obrolan lengkap dengan socket terautentikasi, ruang, dan riwayat pesan, ikuti [Bangun backend obrolan waktu nyata di Node.js](/tutorials/realtime-chat).

Di Nest, sebuah gateway adalah class yang diberi anotasi decorator `@WebSocketGateway()`. Gateway bersifat tidak bergantung pada platform (platform-agnostic), sehingga dapat bekerja dengan library WebSocket apa pun selama adapter-nya tersedia. Nest mendukung dua platform WebSocket secara bawaan: [socket.io](https://github.com/socketio/socket.io) dan [ws](https://github.com/websockets/ws). Pilih yang paling sesuai dengan kebutuhan Anda. Anda juga dapat membangun adapter sendiri dengan mengikuti [panduan adapter](/websockets/adapter).

<figure><img class="illustrative-image" src="/assets/Gateways_1.png" /></figure>

> info **Petunjuk** Gateway adalah [provider](/providers): mereka dapat menginjeksi dependensi melalui constructor class, dan class lain (provider dan controller) dapat menginjeksinya.

#### Instalasi

Untuk mulai membangun aplikasi berbasis WebSocket, instal terlebih dahulu package yang diperlukan:

```bash
@@filename()
$ npm i --save @nestjs/websockets @nestjs/platform-socket.io
@@switch
$ npm i --save @nestjs/websockets @nestjs/platform-socket.io
```

#### Ringkasan

Secara bawaan, setiap gateway mendengarkan pada port yang sama dengan **server HTTP**. Untuk menggunakan port yang berbeda, teruskan sebagai argumen pertama ke decorator, misalnya `@WebSocketGateway(80)`, dengan `80` sebagai nomor port yang dipilih. Anda juga dapat mengatur [namespace](https://socket.io/docs/v4/namespaces/) yang digunakan oleh gateway:

```typescript
@WebSocketGateway(80, { namespace: 'events' })
```

> warning **Peringatan** Gateway tidak diinstansiasi sampai direferensikan di dalam array providers milik module yang sudah ada.

Argumen kedua pada decorator `@WebSocketGateway()` meneruskan [opsi server](https://socket.io/docs/v4/server-options/) yang didukung ke constructor server socket. Jika Anda tidak memerlukan port kustom, teruskan objek opsi sebagai satu-satunya argumen.

```typescript
@WebSocketGateway(81, { transports: ['websocket'] })
```

Gateway kini sudah mendengarkan, tetapi belum berlangganan (subscribe) ke pesan masuk apa pun. Mari buat handler yang berlangganan ke pesan `events` dan merespons klien dengan data yang sama.

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
handleEvent(@MessageBody() data: string): string {
  return data;
}
@@switch
@Bind(MessageBody())
@SubscribeMessage('events')
handleEvent(data) {
  return data;
}
```

> info **Petunjuk** Decorator `@SubscribeMessage()` dan `@MessageBody()` diimpor dari package `@nestjs/websockets`.

Setelah gateway dibuat, daftarkan di dalam sebuah module.

```typescript
@@filename(events.module)
import { Module } from '@nestjs/common';
import { EventsGateway } from './events.gateway.js';

@Module({
  providers: [EventsGateway]
})
export class EventsModule {}
```

Anda juga dapat meneruskan kunci property ke decorator `@MessageBody()` untuk mengekstrak property tersebut dari body pesan yang masuk:

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
handleEvent(@MessageBody('id') id: number): number {
  // id === messageBody.id
  return id;
}
@@switch
@Bind(MessageBody('id'))
@SubscribeMessage('events')
handleEvent(id) {
  // id === messageBody.id
  return id;
}
```

Jika Anda memilih untuk tidak menggunakan decorator, kode berikut setara secara fungsional:

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
handleEvent(client: Socket, data: string): string {
  return data;
}
@@switch
@SubscribeMessage('events')
handleEvent(client, data) {
  return data;
}
```

Pada contoh di atas, method `handleEvent()` menerima dua argumen. Yang pertama adalah [instance socket](https://socket.io/docs/v4/server-api/#socket) khusus platform, dan yang kedua adalah data yang diterima dari klien. Pendekatan ini tidak disarankan, karena mengharuskan Anda melakukan mock terhadap instance `socket` di setiap unit test.

Ketika pesan `events` diterima, handler mengirimkan konfirmasi (acknowledgment) dengan data yang sama seperti yang dikirim melalui jaringan. Anda juga dapat memancarkan (emit) pesan dengan API khusus library, misalnya method `client.emit()`. Untuk mengakses instance socket yang terhubung, gunakan decorator `@ConnectedSocket()`.

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
handleEvent(
  @MessageBody() data: string,
  @ConnectedSocket() client: Socket,
): string {
  return data;
}
@@switch
@Bind(MessageBody(), ConnectedSocket())
@SubscribeMessage('events')
handleEvent(data, client) {
  return data;
}
```

> info **Petunjuk** Decorator `@ConnectedSocket()` diimpor dari package `@nestjs/websockets`.

Namun, pesan yang Anda pancarkan langsung melalui socket akan melewati interceptor, yang hanya melihat nilai kembalian handler. Jika Anda tidak ingin merespons klien, hilangkan pernyataan `return` (atau kembalikan `null` atau `undefined`). Nilai falsy lainnya, seperti `false` atau `0`, tetap akan dikirim sebagai response.

Ketika klien memancarkan pesan sebagai berikut, method `handleEvent()` akan dieksekusi:

```typescript
socket.emit('events', { name: 'Nest' });
```

Untuk menerima response yang dikirim oleh handler di atas, klien harus melampirkan callback konfirmasi (acknowledgment) yang sesuai:

```typescript
socket.emit('events', { name: 'Nest' }, (data) => console.log(data));
```

Mengembalikan nilai dari handler pesan secara implisit mengirimkan konfirmasi, tetapi skenario tingkat lanjut sering kali memerlukan kontrol langsung atas callback konfirmasi tersebut.

Decorator parameter `@Ack()` menginjeksi fungsi callback `ack` secara langsung ke dalam handler pesan. Ketika Anda menggunakannya, Nest tidak mengirimkan konfirmasi berdasarkan nilai kembalian, sehingga Anda harus memanggil `ack()` sendiri. Tanpa decorator tersebut, callback diteruskan sebagai argumen ketiga dari method.

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
handleEvent(
  @MessageBody() data: string,
  @Ack() ack: (response: { status: string; data: string }) => void,
) {
  ack({ status: 'received', data });
}
@@switch
@Bind(MessageBody(), Ack())
@SubscribeMessage('events')
handleEvent(data, ack) {
  ack({ status: 'received', data });
}
```

#### Beberapa response

Konfirmasi (acknowledgment) hanya dikirim sekali, dan implementasi WebSocket native tidak mendukungnya. Untuk mengatasi keterbatasan ini, kembalikan objek dengan dua property: `event`, nama event yang dipancarkan, dan `data`, payload yang akan diteruskan ke klien.

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
handleEvent(@MessageBody() data: unknown): WsResponse<unknown> {
  const event = 'events';
  return { event, data };
}
@@switch
@Bind(MessageBody())
@SubscribeMessage('events')
handleEvent(data) {
  const event = 'events';
  return { event, data };
}
```

> info **Petunjuk** Interface `WsResponse` diimpor dari package `@nestjs/websockets`.

> warning **Peringatan** Jika field `data` Anda bergantung pada `ClassSerializerInterceptor`, kembalikan instance class yang mengimplementasikan `WsResponse`, karena interceptor mengabaikan response berupa objek JavaScript biasa.

Untuk menerima response yang masuk, klien harus menambahkan event listener lain.

```typescript
socket.on('events', (data) => console.log(data));
```

#### Response asinkron

Handler pesan dapat merespons secara sinkron maupun **asinkron**, sehingga method `async` didukung. Handler pesan juga dapat mengembalikan `Observable`, di mana setiap nilai yang dipancarkan akan dikirim ke klien hingga stream selesai.

```typescript
@@filename(events.gateway)
@SubscribeMessage('events')
onEvent(@MessageBody() data: unknown): Observable<WsResponse<number>> {
  const event = 'events';
  const response = [1, 2, 3];

  return from(response).pipe(
    map(data => ({ event, data })),
  );
}
@@switch
@Bind(MessageBody())
@SubscribeMessage('events')
onEvent(data) {
  const event = 'events';
  const response = [1, 2, 3];

  return from(response).pipe(
    map(data => ({ event, data })),
  );
}
```

Pada contoh di atas, handler pesan merespons sebanyak **3 kali** (sekali untuk setiap item di dalam array).

#### Lifecycle hook

Gateway mendukung tiga lifecycle hook. Masing-masing memiliki interface yang sesuai, dijelaskan pada tabel berikut:

<table>
  <tr>
    <td>
      <code>OnGatewayInit</code>
    </td>
    <td>
      Memerlukan method <code>afterInit()</code>, yang menerima instance server khusus library sebagai argumen.
    </td>
  </tr>
  <tr>
    <td>
      <code>OnGatewayConnection</code>
    </td>
    <td>
      Memerlukan method <code>handleConnection()</code>, yang menerima instance socket klien khusus library sebagai
      argumen pertamanya.
    </td>
  </tr>
  <tr>
    <td>
      <code>OnGatewayDisconnect</code>
    </td>
    <td>
      Memerlukan method <code>handleDisconnect()</code>, yang menerima instance socket klien khusus library sebagai
      argumen pertamanya.
    </td>
  </tr>
</table>

> info **Petunjuk** Setiap interface lifecycle diekspos dari package `@nestjs/websockets`.

> warning **Peringatan** Nest tidak menunggu `handleConnection()` yang async selesai sebelum menangani pesan dari klien, sehingga hook ini bukan merupakan gerbang (gate): pesan yang datang sebelum klien diputus koneksinya tetap akan ditangani. Untuk memeriksa setiap pesan, ikat [guard](/websockets/guards) ke handler pesan. Untuk menolak klien sebelum pesan apa pun darinya ditangani, gunakan middleware tingkat koneksi sebagai gantinya: `server.use()` milik socket.io di dalam `afterInit()`, atau dengan `WsAdapter`, fungsi `verifyClient` di opsi `@WebSocketGateway()`.

> warning **Peringatan** Nest juga tidak menunggu `afterInit()` yang async: klien dapat terhubung saat masih berjalan. Daftarkan pemeriksaan koneksi di dalamnya secara sinkron, dan lakukan penyiapan asinkron yang diperlukan di `onModuleInit()`, yang ditunggu oleh Nest sebelum menerima klien. Untuk gateway request-scoped atau transient, `afterInit()` berjalan sebelum instance apa pun ada, sehingga hanya dapat menggunakan argumen `server`-nya: field dan provider yang diinjeksi pada gateway bernilai `undefined`.

#### Server dan Namespace

Terkadang, Anda mungkin memerlukan akses langsung ke instance server native yang **khusus platform**. Nest meneruskannya sebagai argumen ke method `afterInit()` (interface `OnGatewayInit`). Sebagai alternatif, gunakan decorator `@WebSocketServer()`.

```typescript
@WebSocketServer()
server: Server;
```

Anda juga dapat mengambil namespace yang sesuai:

```typescript
@WebSocketGateway({ namespace: 'my-namespace' })
export class EventsGateway {
  @WebSocketServer()
  namespace: Namespace;
}
```

Decorator `@WebSocketServer()` menginjeksi instance server berdasarkan metadata yang disimpan oleh decorator `@WebSocketGateway()`. Jika Anda meneruskan opsi `namespace` ke `@WebSocketGateway()`, `@WebSocketServer()` akan menginjeksi instance `Namespace` alih-alih instance `Server`.

> warning **Perhatian** Decorator `@WebSocketServer()` diimpor dari package `@nestjs/websockets`.

Nest menetapkan instance server ke property ini setelah siap digunakan.

<app-banner-enterprise></app-banner-enterprise>

#### Gateway request-scoped

Mulai dari NestJS v12, gateway mendukung provider [request-scoped](/fundamentals/injection-scopes). Nest membuat instance baru dari setiap dependensi request-scoped untuk setiap socket yang terhubung. Instance tersebut hidup selama koneksi berlangsung, sehingga aman untuk menyimpan state per koneksi.

Injeksi socket itu sendiri dengan token `REQUEST`, dengan cara yang sama seperti Anda menginjeksi request HTTP ke dalam provider HTTP request-scoped:

```typescript
@@filename(connection-state.service)
import { Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Socket } from 'socket.io';

@Injectable({ scope: Scope.REQUEST })
export class ConnectionStateService {
  private sequence = 0;

  constructor(@Inject(REQUEST) private readonly client: Socket) {}

  next() {
    return { clientId: this.client.id, sequence: ++this.sequence };
  }
}
```

Gateway kemudian menginjeksinya seperti provider lainnya:

```typescript
@@filename(events.gateway)
@WebSocketGateway()
export class EventsGateway {
  constructor(private readonly connectionState: ConnectionStateService) {}

  handleConnection(client: Socket) {
    client.emit('connected', this.connectionState.next());
  }

  @SubscribeMessage('state')
  onState() {
    return { event: 'state', data: this.connectionState.next() };
  }
}
```

Karena scope terikat pada koneksi alih-alih pada satu pesan, penghitung `sequence` di atas bertambah di setiap pesan yang diterima pada socket tersebut, sementara klien kedua mendapatkan instance independennya sendiri. Nest menghapus instance request-scoped ketika socket terputus.

> warning **Perhatian** Seperti halnya HTTP, provider request-scoped menambah overhead instansiasi per koneksi. Gunakan scope singleton bawaan kecuali Anda memerlukan state per koneksi.

#### Contoh

Contoh yang berfungsi tersedia di [sampel 02-gateways](https://github.com/nestjs/nest/tree/master/sample/02-gateways).
