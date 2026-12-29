### Adapter

Module WebSockets bersifat platform-agnostic, sehingga Anda dapat menggunakan library Anda sendiri (atau bahkan implementasi native) dengan mengimplementasikan interface `WebSocketAdapter`. Interface ini memerlukan method yang dijelaskan pada tabel berikut:

<table>
  <tr>
    <td><code>create</code></td>
    <td>Membuat instance server socket berdasarkan argumen yang diteruskan</td>
  </tr>
  <tr>
    <td><code>bindClientConnect</code></td>
    <td>Mengikat event koneksi client</td>
  </tr>
  <tr>
    <td><code>bindClientDisconnect</code></td>
    <td>Mengikat event pemutusan koneksi client (opsional)</td>
  </tr>
  <tr>
    <td><code>bindMessageHandlers</code></td>
    <td>Mengikat pesan masuk ke message handler yang sesuai</td>
  </tr>
  <tr>
    <td><code>close</code></td>
    <td>Menghentikan instance server</td>
  </tr>
</table>

#### Memperluas socket.io

Package [socket.io](https://github.com/socketio/socket.io) dibungkus dalam class `IoAdapter`. Anda dapat memperluas class ini untuk meningkatkan fungsionalitas dasar adapter tersebut. Misalnya, anggap aplikasi Anda harus menyiarkan event ke beberapa instance web service yang menggunakan load-balancing. Untuk mendukung hal ini, perluas `IoAdapter` dan lakukan override pada satu method yang bertanggung jawab untuk membuat instance server socket.io baru. Pertama, instal package yang diperlukan.

> warning **Peringatan** Untuk menggunakan socket.io dengan beberapa instance yang menggunakan load-balancing, Anda harus menonaktifkan polling dengan mengatur `transports: ['websocket']` pada konfigurasi socket.io client Anda, atau mengaktifkan routing berbasis cookie (sticky session) pada load balancer Anda. Redis saja tidak cukup. Lihat [Enabling sticky session](https://socket.io/docs/v4/using-multiple-nodes/#enabling-sticky-session) pada dokumentasi socket.io untuk informasi lebih lanjut.

```bash
$ npm i --save redis socket.io @socket.io/redis-adapter
```

Setelah package terinstal, buat class `RedisIoAdapter`.

```typescript
import { IoAdapter } from '@nestjs/platform-socket.io';
import { ServerOptions } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';

export class RedisIoAdapter extends IoAdapter {
  private adapterConstructor: ReturnType<typeof createAdapter>;

  async connectToRedis(): Promise<void> {
    const pubClient = createClient({ url: `redis://localhost:6379` });
    const subClient = pubClient.duplicate();

    await Promise.all([pubClient.connect(), subClient.connect()]);

    this.adapterConstructor = createAdapter(pubClient, subClient);
  }

  createIOServer(port: number, options?: ServerOptions): any {
    const server = super.createIOServer(port, options);
    server.adapter(this.adapterConstructor);
    return server;
  }
}
```

Kemudian beralihlah ke adapter Redis yang baru Anda buat.

```typescript
const app = await NestFactory.create(AppModule);
const redisIoAdapter = new RedisIoAdapter(app);
await redisIoAdapter.connectToRedis();

app.useWebSocketAdapter(redisIoAdapter);
```

#### Library ws

Adapter lain yang tersedia adalah `WsAdapter`, yang bertindak sebagai proxy antara framework dan library [ws](https://github.com/websockets/ws) yang cepat dan telah teruji secara menyeluruh. Adapter ini sepenuhnya kompatibel dengan WebSocket native browser dan lebih cepat daripada package socket.io. Namun, adapter ini menawarkan fitur bawaan yang jauh lebih sedikit, yang memang tidak dibutuhkan oleh banyak aplikasi.

> info **Petunjuk** Library `ws` tidak mendukung namespace (saluran komunikasi yang dipopulerkan oleh `socket.io`), dan `WsAdapter` akan melempar error jika Anda mengatur opsi `namespace`. Untuk meniru fitur ini, pasang beberapa server `ws` pada path yang berbeda (misalnya, `@WebSocketGateway({{ '{' }} path: '/users' {{ '}' }})`).

Untuk menggunakan `ws`, pertama-tama instal package yang diperlukan:

```bash
$ npm i --save @nestjs/platform-ws
```

Setelah package terinstal, ganti adapter:

```typescript
const app = await NestFactory.create(AppModule);
app.useWebSocketAdapter(new WsAdapter(app));
```

> info **Petunjuk** `WsAdapter` diimpor dari `@nestjs/platform-ws`.

`WsAdapter` menangani pesan dalam format `{{ '{' }} event: string, data: any {{ '}' }}`. Untuk menerima dan memproses pesan dalam format yang berbeda, konfigurasikan message parser yang mengonversinya ke format ini.

```typescript
const wsAdapter = new WsAdapter(app, {
  // To handle messages in the [event, data] format
  messageParser: (data) => {
    const [event, payload] = JSON.parse(data.toString());
    return { event, data: payload };
  },
});
```

Sebagai alternatif, Anda dapat mengatur message parser setelah membuat adapter dengan method `setMessageParser()`.

Ketika gateway berbagi server HTTP milik aplikasi, listener `upgrade` lainnya dapat melayani path mereka sendiri pada server tersebut, misalnya [GraphQL subscriptions](/graphql/subscriptions). `WsAdapter` menyerahkan request upgrade untuk path yang tidak dilayani oleh satu pun gateway miliknya kepada listener tersebut, dan menutup koneksi jika tidak ada satu pun yang menjawab handshake dalam satu detik. Ketika ia menjadi satu-satunya listener `upgrade`, ia akan langsung menutup request tersebut. Jika listener lain menjawab terlambat, misalnya setelah mengautentikasi request, naikkan jeda dengan opsi `unclaimedUpgradeTimeout` (dalam milidetik), atau atur ke `0` untuk menyerahkan koneksi tersebut ke listener lain. Nilai yang bukan angka, seperti `NaN` yang dihasilkan `Number()` dari variabel lingkungan yang belum diatur, akan menggunakan nilai default. Untuk menunggu lima detik:

```typescript
const wsAdapter = new WsAdapter(app, {
  unclaimedUpgradeTimeout: 5000,
});
```

Ketika aplikasi ditutup (`app.close()`, atau sinyal sistem setelah [shutdown hooks](/fundamentals/lifecycle-events#penutupan-aplikasi) diaktifkan), `WsAdapter` memutus koneksi setiap client sekaligus, sehingga balasan untuk pesan yang masih ditangani akan hilang.

Dengan opsi `gracefulShutdown`, ia membiarkan pekerjaan tersebut selesai terlebih dahulu. Ia berhenti menerima koneksi baru (request upgrade ke gateway pada server HTTP aplikasi akan mendapatkan response `503`) dan pesan baru dari client yang terhubung. Setelah pesan yang dikirim client selesai ditangani dan balasannya terkirim, ia menutup koneksi client dengan kode penutupan `1001` ("Going Away"). Opsi `gracePeriod` menetapkan waktu terlama yang diizinkan untuk proses ini, dalam milidetik (default: `10000`); client yang masih terhubung setelah waktu tersebut akan diputus koneksinya, dan sebuah peringatan akan dicatat ke log. Handler yang mengembalikan stream yang tidak pernah selesai dianggap masih ditangani, sehingga client-nya baru akan diputus koneksinya saat itu.

```typescript
app.useWebSocketAdapter(
  new WsAdapter(app, {
    gracefulShutdown: true,
    gracePeriod: 30000,
  }),
);
```

> info **Petunjuk** Dalam aplikasi yang dibuat dengan `NestFactory.create()`, gateway ditutup setelah hook `onModuleDestroy()` dan `beforeApplicationShutdown()` selesai dijalankan, dan sebelum `onApplicationShutdown()` dipanggil. Lepaskan sumber daya yang digunakan oleh message handler, seperti koneksi basis data, di dalam `onApplicationShutdown()`.

#### Batas

Kedua adapter bawaan membatasi berapa banyak pesan dari satu client yang ditangani secara bersamaan, secara bawaan 1000: `IoAdapter` menghitung setiap event secara terpisah, sedangkan `WsAdapter` menghitung seluruh pesan client secara bersamaan. Pesan berikutnya akan menunggu giliran. Ubah batas ini dengan opsi `maxConcurrentMessages`, atau atur ke `Infinity` untuk menghapus batas (dengan `0`, tidak ada pesan yang ditangani).

`IoAdapter` juga membatasi pesan yang menunggu: client dengan lebih dari 10000 pesan untuk satu event yang menunggu akan diputuskan koneksinya, dan peringatan akan dicatat di log. Ubah hal ini dengan opsi `maxWaitingMessages`, atau atur ke `Infinity` untuk menghapus batas.

```typescript
app.useWebSocketAdapter(
  new IoAdapter(app, {
    maxConcurrentMessages: 100,
    maxWaitingMessages: 1000,
  }),
);
```

`WsAdapter` menerima dua batas tambahan:

- `maxPayload`: ukuran pesan terbesar, dalam byte, yang boleh dikirim oleh client (bawaan: 1 MiB; sebelum NestJS v12.5, nilai bawaan `ws` sebesar 100 MiB yang berlaku). Client yang mengirim pesan lebih besar akan diputuskan koneksinya dengan kode penutupan `1009`. Opsi `maxPayload` pada gateway memiliki prioritas lebih tinggi. Atur ke `0` untuk menghapus batas.
- `maxSendBufferSize`: berapa banyak byte yang dapat diantrekan untuk client yang tidak membaca pesan yang dikirimkan kepadanya sebelum koneksinya diputuskan (bawaan: 128 MiB). Atur ke `0` untuk menghapus batas.

```typescript
app.useWebSocketAdapter(
  new WsAdapter(app, {
    maxPayload: 10 * 1024 * 1024,
  }),
);
```

Batas yang bukan angka, seperti `NaN` yang dihasilkan `Number()` dari environment variable yang tidak diatur, akan menggunakan nilai bawaannya.

`IoAdapter`, dan juga setiap class yang memperluasnya, akan memutuskan koneksi client yang pesannya merujuk pada nilai biner yang sama (`Buffer`, `ArrayBuffer` atau view darinya, atau `Blob`) lebih dari sekali, dan mencatat peringatan di log. Client Socket.IO tidak mengirim pesan seperti itu.

#### Lanjutan (adapter kustom)

Untuk tujuan demonstrasi, kita akan mengintegrasikan library [ws](https://github.com/websockets/ws) secara manual. Seperti yang telah disebutkan, adapter untuk library ini sudah tersedia: class `WsAdapter` yang diekspos dari package `@nestjs/platform-ws`. Implementasi sederhana bisa terlihat seperti ini:

```typescript
@@filename(ws-adapter)
import WebSocket, { WebSocketServer } from 'ws';
import { WebSocketAdapter, INestApplicationContext } from '@nestjs/common';
import { MessageMappingProperties } from '@nestjs/websockets';
import { Observable, fromEvent, EMPTY } from 'rxjs';
import { mergeMap, filter } from 'rxjs/operators';

export class WsAdapter implements WebSocketAdapter {
  constructor(private app: INestApplicationContext) {}

  create(port: number, options: any = {}): any {
    return new WebSocketServer({ port, ...options });
  }

  bindClientConnect(server: WebSocketServer, callback: (...args: any[]) => void) {
    server.on('connection', callback);
  }

  bindMessageHandlers(
    client: WebSocket,
    handlers: MessageMappingProperties[],
    process: (data: any) => Observable<any>,
  ) {
    fromEvent(client, 'message')
      .pipe(
        mergeMap(data => this.bindMessageHandler(data, handlers, process)),
        filter(result => result),
      )
      .subscribe(response => client.send(JSON.stringify(response)));
  }

  bindMessageHandler(
    buffer: any,
    handlers: MessageMappingProperties[],
    process: (data: any) => Observable<any>,
  ): Observable<any> {
    const message = JSON.parse(buffer.data);
    const messageHandler = handlers.find(
      handler => handler.message === message.event,
    );
    if (!messageHandler) {
      return EMPTY;
    }
    return process(messageHandler.callback(message.data));
  }

  close(server: WebSocketServer) {
    server.close();
  }
}
```

> info **Petunjuk** Untuk menggunakan library [ws](https://github.com/websockets/ws), gunakan `WsAdapter` bawaan daripada membuat sendiri.

Kemudian atur adapter kustom dengan method `useWebSocketAdapter()`:

```typescript
@@filename(main)
const app = await NestFactory.create(AppModule);
app.useWebSocketAdapter(new WsAdapter(app));
```

#### Contoh

Contoh kerja yang menggunakan `WsAdapter` tersedia di [contoh 16-gateways-ws](https://github.com/nestjs/nest/tree/master/sample/16-gateways-ws).
