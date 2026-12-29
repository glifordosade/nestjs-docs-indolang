### Redis

Transporter [Redis](https://redis.io/) mengimplementasikan paradigma pengiriman pesan publish/subscribe dan menggunakan fitur [Pub/Sub](https://redis.io/topics/pubsub) dari Redis. Pesan yang dipublikasikan dikategorikan dalam channel, tanpa publisher mengetahui subscriber mana (jika ada) yang akan menerimanya. Setiap microservice dapat melakukan subscribe ke sejumlah channel, dan satu pesan dapat diterima oleh banyak subscriber. Pesan yang dipertukarkan melalui channel bersifat **fire-and-forget**: jika sebuah pesan dipublikasikan dan tidak ada subscriber yang tertarik dengannya, pesan tersebut akan dihapus dan tidak dapat dipulihkan. Akibatnya, tidak ada jaminan bahwa suatu pesan atau event ditangani oleh setidaknya satu layanan.

<figure><img class="illustrative-image" src="/assets/Redis_1.png" /></figure>

#### Instalasi

Untuk mulai membangun microservice berbasis Redis, pasang terlebih dahulu package yang diperlukan:

```bash
$ npm i --save ioredis
```

#### Ringkasan

Untuk menggunakan transporter Redis, teruskan objek opsi berikut ke method `createMicroservice()`:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.REDIS,
  options: {
    host: 'localhost',
    port: 6379,
  },
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.REDIS,
  options: {
    host: 'localhost',
    port: 6379,
  },
});
```

> info **Petunjuk** Enum `Transport` diimpor dari package `@nestjs/microservices`.

#### Opsi

Property `options` bersifat spesifik untuk transporter yang dipilih. Transporter <strong>Redis</strong> mengekspos property yang dijelaskan di bawah ini.

<table>
  <tr>
    <td><code>host</code></td>
    <td>Hostname koneksi</td>
  </tr>
  <tr>
    <td><code>port</code></td>
    <td>Port koneksi</td>
  </tr>
  <tr>
    <td><code>retryAttempts</code></td>
    <td>Jumlah percobaan ulang koneksi (default: <code>0</code>, yaitu tanpa percobaan ulang)</td>
  </tr>
  <tr>
    <td><code>retryDelay</code></td>
    <td>Jeda antar percobaan ulang koneksi (ms) (default: <code>5000</code>)</td>
  </tr>
  <tr>
    <td><code>wildcards</code></td>
    <td>Mengaktifkan subscription wildcard Redis, menginstruksikan transporter untuk menggunakan <code>psubscribe</code>/<code>pmessage</code> di balik layar (default: <code>false</code>)</td>
  </tr>
  <tr>
    <td><code>maxWildcardChannelLength</code></td>
    <td>Dengan <code>wildcards</code>, panjang maksimum (dalam karakter) dari channel tempat request yang cocok dengan pola wildcard dapat dipublikasikan. Request pada channel yang lebih panjang tidak akan dijawab, dan error akan dicatat ke log. Nilai yang bukan angka, seperti <code>NaN</code> yang dihasilkan <code>Number()</code> dari variabel lingkungan yang belum diatur, akan menggunakan nilai default. Atur ke <code>0</code> untuk menonaktifkan (default: <code>1024</code>)</td>
  </tr>
  <tr>
    <td><code>maxMessageSize</code></td>
    <td>Ukuran maksimum pesan, dalam karakter (dalam byte untuk client dengan <code>returnBuffers</code>). Server mencatat dan melewati pesan yang lebih besar, dan client membuang balasan yang lebih besar, sehingga request hanya gagal saat timeout. Atur ke <code>Infinity</code> untuk menghapus batas. Memerlukan NestJS v12.7 atau lebih baru (default: <code>16777216</code>, yaitu 16 MiB)</td>
  </tr>
  <tr>
    <td><code>gracefulShutdown</code></td>
    <td>Mengaktifkan graceful shutdown. Saat diaktifkan, server terlebih dahulu berhenti berlangganan dari channel-nya, lalu menunggu request dan event yang sedang ditangani sebelum menutup koneksinya (default: <code>false</code>)</td>
  </tr>
  <tr>
    <td><code>gracePeriod</code></td>
    <td>Waktu tunggu terlama untuk request dan event yang sedang ditangani saat <code>gracefulShutdown</code> diaktifkan (ms) (default: <code>10000</code>)</td>
  </tr>
  <tr>
    <td><code>returnBuffers</code></td>
    <td>Khusus client. Mendengarkan event <code>messageBuffer</code> milik ioredis sebagai pengganti <code>message</code> sehingga balasan non-JSON mencapai deserializer sebagai instance <code>Buffer</code> mentah (lihat <a href="/microservices/redis#binary-responses">respons biner</a>; default: <code>false</code>)</td>
  </tr>
</table>

Transporter ini juga mendukung semua property dari client resmi [ioredis](https://redis.github.io/ioredis/index.html#RedisOptions).

> info **Petunjuk** Handler yang mengembalikan stream yang tidak pernah selesai dianggap masih sedang ditangani, sehingga menutup server akan memakan seluruh `gracePeriod`.

#### Client

Seperti halnya transporter microservice lainnya, Anda memiliki <a href="/microservices/basics#client-producer-class">beberapa opsi</a> untuk membuat instance `ClientProxy` Redis.

Salah satu cara untuk membuat instance adalah dengan menggunakan `ClientsModule`. Impor module tersebut dan gunakan method `register()` untuk meneruskan objek opsi dengan property yang sama seperti yang ditunjukkan di atas untuk method `createMicroservice()`, ditambah property `name` yang akan digunakan sebagai injection token. Baca selengkapnya tentang `ClientsModule` di <a href="/microservices/basics#client-producer-class">bagian client pada ringkasan</a>.

```typescript
@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'MATH_SERVICE',
        transport: Transport.REDIS,
        options: {
          host: 'localhost',
          port: 6379,
        }
      },
    ]),
  ]
  ...
})
```

Anda juga dapat membuat client dengan `ClientProxyFactory` atau decorator `@Client()`. Keduanya dijelaskan di <a href="/microservices/basics#client-producer-class">bagian client pada ringkasan</a>.

#### Response biner

Untuk menerima balasan biner non-JSON pada client Redis tanpa decoding UTF-8, set `returnBuffers: true` dan sediakan `deserializer` kustom yang men-decode setiap `Buffer` menjadi `IncomingResponse` dengan `id` paket yang cocok. Contoh di bawah mengasumsikan responder memublikasikan `<id>:<payload>` pada channel `<pattern>.reply`:

```typescript
import { Deserializer, IncomingResponse } from '@nestjs/microservices';

class BinaryDeserializer implements Deserializer<
  Buffer | IncomingResponse,
  IncomingResponse
> {
  deserialize(value: Buffer | IncomingResponse): IncomingResponse {
    if (!Buffer.isBuffer(value)) {
      return value;
    }
    const separatorIndex = value.indexOf(':');
    if (separatorIndex === -1) {
      throw new Error('Invalid binary reply frame');
    }
    return {
      id: value.subarray(0, separatorIndex).toString(),
      isDisposed: true, // marks the single reply as complete
      err: null,
      response: value.subarray(separatorIndex + 1),
    };
  }
}
```

Teruskan `returnBuffers: true` dan `deserializer: new BinaryDeserializer()` pada `options` client. Client tetap mencoba menjalankan `JSON.parse()` pada setiap balasan sebelum memanggil `deserialize()`, sehingga balasan JSON yang valid diterima sebagai objek hasil parsing sementara payload non-JSON diterima sebagai instance `Buffer` mentah. Tanpa `deserializer` kustom, buffer non-JSON tidak dapat dicocokkan dengan panggilan `send()` yang sedang menunggu.

#### Konteks

Dalam skenario yang lebih kompleks, Anda mungkin memerlukan informasi tambahan mengenai request yang masuk. Dengan transporter Redis, Anda dapat mengakses objek `RedisContext`.

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: RedisContext) {
  console.log(`Channel: ${context.getChannel()}`);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(`Channel: ${context.getChannel()}`);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()`, dan `RedisContext` diimpor dari package `@nestjs/microservices`.

#### Wildcard

Untuk mengaktifkan dukungan wildcard, set opsi `wildcards` ke `true`. Hal ini menginstruksikan transporter untuk menggunakan `psubscribe` dan `pmessage` di balik layar.

```typescript
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.REDIS,
  options: {
    // Other options
    wildcards: true,
  },
});
```

Teruskan opsi `wildcards` saat membuat instance client juga.

Dengan opsi ini diaktifkan, Anda dapat menggunakan wildcard dalam pola pesan dan event Anda. Misalnya, untuk melakukan subscribe ke semua channel yang diawali dengan `notifications.`, gunakan pola berikut:

```typescript
@EventPattern('notifications.*')
```

#### Pembaruan status instance

Untuk mendapatkan pembaruan real-time mengenai koneksi dan status instance driver yang mendasarinya, lakukan subscribe ke stream `status`. Stream ini menyediakan pembaruan status yang spesifik untuk driver yang dipilih. Untuk driver Redis, stream `status` memancarkan event `connected`, `disconnected`, dan `reconnecting`.

```typescript
this.client.status.subscribe((status: RedisStatus) => {
  console.log(status);
});
```

> info **Petunjuk** Tipe `RedisStatus` diimpor dari package `@nestjs/microservices`.

Demikian pula, Anda dapat melakukan subscribe ke stream `status` server untuk menerima notifikasi tentang status server.

```typescript
const server = app.connectMicroservice<MicroserviceOptions>(...);
server.status.subscribe((status: RedisStatus) => {
  console.log(status);
});
```

#### Mendengarkan event Redis

Dalam beberapa kasus, Anda mungkin ingin mendengarkan event internal yang dipancarkan oleh microservice. Misalnya, Anda dapat mendengarkan event `error` untuk memicu operasi tambahan saat terjadi error. Untuk melakukannya, gunakan method `on()`. Karena transporter Redis menggunakan dua koneksi (lihat [akses driver yang mendasari](#akses-driver-yang-mendasari)), callback menerima koneksi yang memancarkan event (`'pub'` atau `'sub'`) sebagai argumen pertamanya:

```typescript
this.client.on('error', (client, err) => {
  console.error(client, err);
});
```

Demikian pula, Anda dapat mendengarkan event internal server:

```typescript
server.on<RedisEvents>('error', (client, err) => {
  console.error(client, err);
});
```

> info **Petunjuk** Tipe `RedisEvents` diimpor dari package `@nestjs/microservices`.

Mulai NestJS v12.1, listener yang didaftarkan dengan method `on()` client akan tetap terdaftar sampai Anda memanggil `close()`, sehingga listener tersebut juga dipasang pada koneksi `pub` dan `sub` baru yang dibuat oleh client pada panggilan `send()` atau `emit()` berikutnya setelah koneksi berakhir (setelah semua `retryAttempts` yang dikonfigurasi habis). Pendaftaran tidak dideduplikasi, jadi daftarkan setiap listener sekali saja daripada mendaftarkannya kembali dari dalam callback-nya atau setelah setiap reconnect.

#### Akses driver yang mendasari

Untuk kasus penggunaan yang lebih lanjut, Anda mungkin perlu mengakses instance driver yang mendasarinya, misalnya, untuk menutup koneksi secara manual atau menggunakan method khusus driver. Namun, dalam sebagian besar kasus, Anda **seharusnya tidak perlu** mengakses driver secara langsung.

Untuk melakukannya, gunakan method `unwrap()`, yang mengembalikan instance driver yang mendasarinya. Parameter tipe generik menentukan tipe instance driver yang Anda harapkan.

```typescript
const [pub, sub] =
  this.client.unwrap<[import('ioredis').Redis, import('ioredis').Redis]>();
```

Demikian pula, Anda dapat mengakses instance driver yang mendasari server:

```typescript
const [pub, sub] =
  server.unwrap<[import('ioredis').Redis, import('ioredis').Redis]>();
```

Tidak seperti transporter lain, transporter Redis mengembalikan tuple dari dua instance `ioredis`: yang pertama memublikasikan pesan, dan yang kedua melakukan subscribe ke pesan tersebut.
