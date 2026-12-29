### NATS

[NATS](https://nats.io) adalah sistem pengiriman pesan open source yang sederhana, aman, dan berkinerja tinggi untuk aplikasi cloud native, pengiriman pesan IoT, dan arsitektur microservices. Server NATS ditulis dalam Go, dan library client tersedia untuk puluhan bahasa pemrograman utama. NATS mendukung pengiriman **At Most Once** maupun **At Least Once**. NATS dapat berjalan di mana saja, mulai dari server besar dan instance cloud hingga edge gateway dan perangkat Internet of Things.

#### Instalasi

Untuk mulai membangun microservice berbasis NATS, pertama-tama instal package yang diperlukan:

```bash
$ npm i --save @nats-io/transport-node
```

> warning **Peringatan** Sejak NestJS v12, transporter NATS menargetkan **NATS v3** dan menggunakan driver `@nats-io/transport-node`. Jika Anda meningkatkan versi dari versi sebelumnya, hapus instalasi package `nats` lama (`npm uninstall nats`) dan instal `@nats-io/transport-node` sebagai gantinya. Lihat [panduan migrasi](/migration-guide#nats-v3) untuk detailnya.

#### Ikhtisar

Untuk menggunakan transporter NATS, teruskan objek opsi berikut ke method `createMicroservice()`:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.NATS,
  options: {
    servers: ['nats://localhost:4222'],
  },
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.NATS,
  options: {
    servers: ['nats://localhost:4222'],
  },
});
```

> info **Petunjuk** Enum `Transport` diimpor dari package `@nestjs/microservices`.

#### Opsi

Objek `options` bersifat khusus untuk transporter yang dipilih. Transporter <strong>NATS</strong> mengekspos [opsi koneksi NATS](https://github.com/nats-io/nats.js/blob/main/core/README.md#connecting-to-a-nats-server), serta property berikut:

<table>
  <tr>
    <td><code>queue</code></td>
    <td>Queue group yang diikuti server Anda untuk subscribe (biarkan <code>undefined</code> untuk mengabaikan pengaturan ini). Baca selengkapnya mengenai queue group NATS <a href="/microservices/nats#queue-groups">di bawah</a>.</td>
  </tr>
  <tr>
    <td><code>gracefulShutdown</code></td>
    <td>Mengaktifkan graceful shutdown. Saat diaktifkan, server terlebih dahulu melakukan unsubscribe dari semua subject, lalu menunggu request dan event yang sedang ditangani selesai sebelum menutup koneksi. Nilai bawaan adalah <code>false</code>.</td>
  </tr>
  <tr>
    <td><code>gracePeriod</code></td>
    <td>Waktu terlama dalam milidetik untuk menunggu request dan event yang sedang ditangani saat <code>gracefulShutdown</code> diaktifkan. Server akan ditutup lebih cepat jika semuanya selesai sebelum waktu tersebut. Nilai bawaan adalah <code>10000</code> ms.</td>
  </tr>
  <tr>
    <td><code>headers</code></td>
    <td>Header yang ditambahkan ke setiap pesan yang dikirim client (lihat <a href="/microservices/nats#record-builders">record builder</a>).</td>
  </tr>
</table>

> info **Petunjuk** Handler yang mengembalikan stream yang tidak pernah selesai dianggap masih sedang ditangani, sehingga penutupan server akan memakan waktu selama seluruh `gracePeriod`.

#### Client

Seperti transporter microservice lainnya, Anda memiliki <a href="/microservices/basics#client-producer-class">beberapa opsi</a> untuk membuat instance `ClientProxy` NATS.

Salah satu cara membuat instance adalah dengan menggunakan `ClientsModule`. Impor module tersebut dan gunakan method `register()` untuk meneruskan objek opsi dengan property yang sama seperti yang ditunjukkan di atas untuk method `createMicroservice()`, ditambah property `name` untuk digunakan sebagai injection token. Baca selengkapnya mengenai `ClientsModule` di <a href="/microservices/basics#client-producer-class">bagian client pada ikhtisar</a>.

```typescript
@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'MATH_SERVICE',
        transport: Transport.NATS,
        options: {
          servers: ['nats://localhost:4222'],
        }
      },
    ]),
  ]
  ...
})
```

Anda juga dapat membuat client dengan `ClientProxyFactory` atau decorator `@Client()`. Keduanya dijelaskan di <a href="/microservices/basics#client-producer-class">bagian client pada ikhtisar</a>.

#### Request-response

Untuk gaya pesan [request-response](/microservices/basics#request-response), transporter NATS tidak menggunakan API bawaan NATS [Request-Reply](https://docs.nats.io/nats-concepts/reqreply). Sebagai gantinya, client memublikasikan "request" pada subject tertentu dengan method `publish()` dan nama reply subject yang unik. Responder mendengarkan subject tersebut dan mengirimkan response ke reply subject. Reply subject dirutekan kembali ke pengirim secara dinamis, terlepas dari lokasi kedua pihak.

#### Berbasis event

Untuk gaya pesan [berbasis event](/microservices/basics#berbasis-event), transporter NATS menggunakan mekanisme bawaan NATS [Publish-Subscribe](https://docs.nats.io/nats-concepts/pubsub). Publisher mengirimkan pesan pada sebuah subject, dan setiap subscriber aktif yang mendengarkan subject tersebut menerima pesan. Subscriber juga dapat mendaftarkan ketertarikan pada subject [wildcard](#wildcard). Pola satu-ke-banyak ini terkadang disebut fan-out.

#### Queue group

NATS menyediakan fitur load balancing bawaan yang disebut [distributed queues](https://docs.nats.io/nats-concepts/queue). Untuk membuat queue subscription, gunakan property `queue` sebagai berikut:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.NATS,
  options: {
    servers: ['nats://localhost:4222'],
    queue: 'cats_queue',
  },
});
```

Untuk menimpa queue group tingkat server bagi subject individual, teruskan `queue` pada argumen ketiga ke `@EventPattern()` atau `@MessagePattern()`. Subject tanpa penimpaan akan menggunakan queue group tingkat server, jika dikonfigurasi.

```typescript
import { Controller } from '@nestjs/common';
import { EventPattern, Payload, Transport } from '@nestjs/microservices';

@Controller()
export class CatsController {
  @EventPattern('cats.created', Transport.NATS, { queue: 'cats_created_queue' })
  handleCatCreated(@Payload() event: { id: string }) {
    console.log(event.id);
  }
}
```

#### Konteks

Dalam skenario yang lebih kompleks, Anda mungkin memerlukan informasi tambahan mengenai request yang masuk. Dengan transporter NATS, Anda dapat mengakses objek `NatsContext`.

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: NatsContext) {
  console.log(`Subject: ${context.getSubject()}`);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(`Subject: ${context.getSubject()}`);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()`, dan `NatsContext` diimpor dari package `@nestjs/microservices`.

#### Wildcard

Sebuah subscription dapat menargetkan subject eksplisit, atau dapat menyertakan wildcard.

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

#### Record builder

Untuk mengonfigurasi opsi pesan, gunakan class `NatsRecordBuilder`. Class ini berfungsi untuk alur request-response maupun berbasis event. Sebagai contoh, untuk menambahkan header `x-version`, gunakan method `setHeaders()`:

```typescript
import * as nats from '@nats-io/nats-core';

// somewhere in your code
const headers = nats.headers();
headers.set('x-version', '1.0.0');

const record = new NatsRecordBuilder(':cat:').setHeaders(headers).build();
this.client.send('replace-emoji', record).subscribe(...);
```

> info **Petunjuk** Class `NatsRecordBuilder` diekspor dari package `@nestjs/microservices`.

Di sisi server, Anda dapat membaca header ini melalui `NatsContext`:

```typescript
@@filename()
@MessagePattern('replace-emoji')
replaceEmoji(@Payload() data: string, @Ctx() context: NatsContext): string {
  const headers = context.getHeaders();
  return headers?.get('x-version') === '1.0.0' ? '🐱' : '🐈';
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('replace-emoji')
replaceEmoji(data, context) {
  const headers = context.getHeaders();
  return headers?.get('x-version') === '1.0.0' ? '🐱' : '🐈';
}
```

Untuk mengonfigurasi header bagi semua request yang dikirim oleh client, teruskan sebagai opsi ke `ClientProxyFactory`:

```typescript
import { Module } from '@nestjs/common';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';

@Module({
  providers: [
    {
      provide: 'API_v1',
      useFactory: () =>
        ClientProxyFactory.create({
          transport: Transport.NATS,
          options: {
            servers: ['nats://localhost:4222'],
            headers: { 'x-version': '1.0.0' },
          },
        }),
    },
  ],
})
export class ApiModule {}
```

Header yang diatur pada record memiliki prioritas lebih tinggi daripada opsi `headers` tingkat client.

Mulai dari NestJS v12.1.3, message handler juga dapat mengembalikan sebuah record. Nest mengirimkan data record sebagai balasan dan header record sebagai header dari pesan balasan:

```typescript
import * as nats from '@nats-io/nats-core';

@MessagePattern('replace-emoji')
replaceEmoji() {
  const headers = nats.headers();
  headers.set('x-version', '1.0.0');

  return new NatsRecordBuilder(':cat:').setHeaders(headers).build();
}
```

#### Serializer dan deserializer kustom

Mulai dari NestJS v12, Nest melakukan serialisasi packet NATS sebagai string JSON, dan deserializer NATS kustom menerima objek pesan NATS lengkap alih-alih `Uint8Array` mentah. Jika Anda telah menulis deserializer kustom, baca payload melalui `msg.json()` alih-alih mendekode byte secara manual:

```typescript
import { Deserializer, IncomingRequest } from '@nestjs/microservices';

export class CustomNatsDeserializer implements Deserializer {
  deserialize(msg: any): IncomingRequest {
    // Previously: JSON.parse(new TextDecoder().decode(msg));
    return msg.json();
  }
}
```

#### Pembaruan status instance

Untuk mendapatkan pembaruan real-time mengenai koneksi dan state dari instance driver yang mendasarinya, lakukan subscribe pada stream `status`. Stream ini menyediakan pembaruan status yang spesifik untuk driver yang dipilih. Untuk driver NATS, stream `status` memancarkan event `connected`, `disconnected`, dan `reconnecting`.

```typescript
this.client.status.subscribe((status: NatsStatus) => {
  console.log(status);
});
```

> info **Petunjuk** Tipe `NatsStatus` diimpor dari package `@nestjs/microservices`.

Serupa dengan itu, Anda dapat melakukan subscribe pada stream `status` milik server untuk menerima notifikasi tentang status server.

```typescript
const server = app.connectMicroservice<MicroserviceOptions>(...);
server.status.subscribe((status: NatsStatus) => {
  console.log(status);
});
```

#### Mendengarkan event NATS

Dalam beberapa kasus, Anda mungkin ingin mendengarkan event internal yang dipancarkan oleh microservice. Transporter NATS memancarkan event `disconnect`, `reconnect`, dan `update` (server cluster ditambahkan atau dihapus). Misalnya, Anda dapat mendengarkan event `disconnect` untuk memicu operasi tambahan ketika koneksi terputus. Untuk melakukannya, gunakan method `on()`, seperti yang ditunjukkan di bawah ini:

```typescript
this.client.on('disconnect', (serverUrl) => {
  console.error(`Disconnected from ${serverUrl}`);
});
```

Serupa dengan itu, Anda dapat mendengarkan event internal milik server:

```typescript
server.on<NatsEvents>('disconnect', (serverUrl) => {
  console.error(`Disconnected from ${serverUrl}`);
});
```

> info **Petunjuk** Tipe `NatsEvents` diimpor dari package `@nestjs/microservices`.

#### Akses driver yang mendasarinya

Untuk kasus penggunaan yang lebih lanjut, Anda mungkin perlu mengakses instance driver yang mendasarinya, misalnya untuk menutup koneksi secara manual atau menggunakan method spesifik driver. Namun, dalam sebagian besar kasus, Anda **seharusnya tidak perlu** mengakses driver secara langsung.

Untuk melakukannya, gunakan method `unwrap()`, yang mengembalikan instance driver yang mendasarinya. Parameter tipe generik menentukan tipe instance driver yang Anda harapkan.

```typescript
const natsConnection =
  this.client.unwrap<import('@nats-io/transport-node').NatsConnection>();
```

Serupa dengan itu, Anda dapat mengakses instance driver yang mendasari server:

```typescript
const natsConnection =
  server.unwrap<import('@nats-io/transport-node').NatsConnection>();
```
