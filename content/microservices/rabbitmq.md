### RabbitMQ

[RabbitMQ](https://www.rabbitmq.com/) adalah message broker open-source dan ringan yang mendukung berbagai protokol messaging. RabbitMQ dapat di-deploy dalam konfigurasi terdistribusi dan terfederasi untuk memenuhi kebutuhan skala tinggi serta ketersediaan tinggi, dan merupakan salah satu message broker yang paling banyak digunakan, baik oleh startup kecil maupun perusahaan besar.

> info **Petunjuk** Untuk dua layanan lengkap yang berkomunikasi melalui RabbitMQ, lengkap dengan event, request-response, retry, dead-letter queue, dan pesan yang bertahan saat terjadi crash, ikuti [Membangun microservice di Node.js dengan RabbitMQ](/tutorials/microservices-rabbitmq).

#### Instalasi

Untuk mulai membangun microservice berbasis RabbitMQ, instal terlebih dahulu package yang diperlukan:

```bash
$ npm i --save amqplib amqp-connection-manager
```

#### Ringkasan

Untuk menggunakan transporter RabbitMQ, teruskan objek opsi berikut ke method `createMicroservice()`:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.RMQ,
  options: {
    urls: ['amqp://localhost:5672'],
    queue: 'cats_queue',
    queueOptions: {
      durable: false
    },
  },
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.RMQ,
  options: {
    urls: ['amqp://localhost:5672'],
    queue: 'cats_queue',
    queueOptions: {
      durable: false
    },
  },
});
```

> info **Petunjuk** Enum `Transport` diimpor dari package `@nestjs/microservices`.

#### Opsi

Property `options` bersifat spesifik untuk transporter yang dipilih. Transporter <strong>RabbitMQ</strong> mengekspos property berikut.

<table>
  <tr>
    <td><code>urls</code></td>
    <td>Array URL koneksi yang akan dicoba secara berurutan</td>
  </tr>
  <tr>
    <td><code>queue</code></td>
    <td>Nama queue yang didengarkan oleh server Anda</td>
  </tr>
  <tr>
    <td><code>prefetchCount</code></td>
    <td>Mengatur jumlah prefetch untuk channel</td>
  </tr>
  <tr>
    <td><code>isGlobalPrefetchCount</code></td>
    <td>Jika <code>true</code>, menerapkan jumlah prefetch per channel alih-alih per consumer</td>
  </tr>
  <tr>
    <td><code>noAck</code></td>
    <td>Jika <code>false</code>, mengaktifkan mode konfirmasi manual. Default-nya adalah <code>true</code></td>
  </tr>
  <tr>
    <td><code>nackOnInternalError</code></td>
    <td>Jika <code>true</code> (dan <code>noAck</code> adalah <code>false</code>), melakukan negative acknowledgement pada pesan tanpa requeue ketika handler-nya gagal dengan error internal, sehingga dead letter exchange menerimanya (lihat <a href="/microservices/rabbitmq#message-acknowledgement">Konfirmasi pesan</a>). Default-nya adalah <code>false</code></td>
  </tr>
  <tr>
    <td><code>consumerTag</code></td>
    <td>Nama yang digunakan server untuk membedakan pengiriman pesan bagi consumer; nama ini tidak boleh sudah digunakan di channel tersebut. Biasanya lebih mudah untuk menghilangkannya, dalam hal ini server akan membuat nama acak dan menyertakannya dalam balasan (lihat <a href="https://amqp-node.github.io/amqplib/channel_api.html#channel_consume" rel="nofollow" target="_blank"><code>channel.consume()</code> di dokumentasi amqplib</a>)</td>
  </tr>
  <tr>
    <td><code>queueOptions</code></td>
    <td>Opsi queue tambahan (lihat <a href="https://amqp-node.github.io/amqplib/channel_api.html#channel_assertQueue" rel="nofollow" target="_blank"><code>channel.assertQueue()</code> di dokumentasi amqplib</a>)</td>
  </tr>
  <tr>
    <td><code>socketOptions</code></td>
    <td>Opsi socket tambahan (lihat <a href="https://amqp-node.github.io/amqplib/channel_api.html#connect" rel="nofollow" target="_blank"><code>connect()</code> di dokumentasi amqplib</a>)</td>
  </tr>
  <tr>
    <td><code>headers</code></td>
    <td>Header yang dikirim bersama setiap pesan. Hanya berlaku untuk konfigurasi producer (client)</td>
  </tr>
  <tr>
    <td><code>replyQueue</code></td>
    <td>Queue balasan untuk producer. Default-nya adalah <code>amq.rabbitmq.reply-to</code></td>
  </tr>
  <tr>
    <td><code>persistent</code></td>
    <td>Jika bernilai truthy, pesan tetap bertahan saat broker dimulai ulang, selama pesan tersebut berada di dalam queue yang juga bertahan saat restart</td>
  </tr>
  <tr>
    <td><code>noAssert</code></td>
    <td>Jika <code>true</code>, queue tidak di-assert sebelum dikonsumsi. Default-nya adalah <code>false</code></td>
  </tr>
  <tr>
    <td><code>wildcards</code></td>
    <td>Atur ke <code>true</code> hanya jika Anda ingin menggunakan topic exchange untuk merutekan pesan ke queue. Mengaktifkannya memungkinkan Anda menggunakan wildcard (<code>*</code>, <code>#</code>) dalam pola message dan event</td>
  </tr>
  <tr>
    <td><code>exchange</code></td>
    <td>Nama exchange. Default-nya adalah nama queue ketika <code>wildcards</code> diatur ke <code>true</code></td>
  </tr>
  <tr>
    <td><code>exchangeType</code></td>
    <td>Tipe exchange. Default-nya adalah <code>topic</code>. Menerima tipe standar AMQP <code>direct</code>, <code>fanout</code>, <code>topic</code>, dan <code>headers</code>, atau nama tipe exchange kustom</td>
  </tr>
  <tr>
    <td><code>exchangeArguments</code></td>
    <td>Argumen tambahan yang diteruskan saat melakukan assert exchange</td>
  </tr>
  <tr>
    <td><code>routingKey</code></td>
    <td>Routing key tambahan untuk topic exchange</td>
  </tr>
  <tr>
    <td><code>maxConnectionAttempts</code></td>
    <td>Jumlah maksimum percobaan koneksi. Hanya berlaku untuk konfigurasi consumer. Default-nya adalah <code>-1</code> (tak terbatas)</td>
  </tr>
  <tr>
    <td><code>maxMessageSize</code></td>
    <td>Ukuran maksimum body pesan, dalam byte. Server mencatat log dan melewati pesan yang lebih besar tanpa men-decode-nya (pesan tersebut mendapatkan negative acknowledgement tanpa requeue ketika <code>noAck</code> adalah <code>false</code>, dan request menerima balasan error), serta client menggagalkan request yang balasannya lebih besar. Mulai NestJS v12.7, server juga menerapkannya pada balasannya sendiri: balasan yang lebih besar tidak dikirim, dan peminta menerima error. Atur ke <code>Infinity</code> untuk menghapus batas tersebut. Nilai yang bukan angka, seperti <code>NaN</code> yang dihasilkan <code>Number()</code> dari environment variable yang tidak diatur, akan menggunakan nilai default. Default-nya adalah <code>16777216</code> (16 MiB)</td>
  </tr>
  <tr>
    <td><code>gracefulShutdown</code></td>
    <td>Mengaktifkan graceful shutdown. Saat diaktifkan, penutupan server pertama-tama membatalkan consumer-nya, lalu menunggu request dan event yang sedang ditangani selesai sebelum menutup channel dan koneksinya. Hanya berlaku untuk konfigurasi consumer. Default-nya adalah <code>false</code></td>
  </tr>
  <tr>
    <td><code>gracePeriod</code></td>
    <td>Waktu terlama dalam milidetik untuk menunggu request dan event yang sedang ditangani saat <code>gracefulShutdown</code> diaktifkan. Server akan menutup lebih cepat jika semuanya selesai sebelum waktu tersebut. Hanya berlaku untuk konfigurasi consumer. Default-nya adalah <code>10000</code></td>
  </tr>
</table>

> info **Petunjuk** Handler yang mengembalikan stream yang tidak pernah selesai masih dianggap sedang ditangani, sehingga penutupan server akan memakan seluruh `gracePeriod`. Dengan `noAck` diatur ke `false`, broker akan memasukkan kembali (requeue) pesan yang masih belum dikonfirmasi saat channel ditutup, sehingga pesan yang handler-nya berlangsung melebihi `gracePeriod` akan dikirimkan ulang.

#### Client

Seperti pada transporter microservice lainnya, Anda memiliki [beberapa opsi](/microservices/basics#klien-class-produser) untuk membuat instance `ClientProxy` RabbitMQ.

Salah satu cara untuk membuat instance adalah dengan menggunakan `ClientsModule`. Impor module tersebut dan panggil method `register()`-nya, dengan meneruskan objek opsi yang memiliki property yang sama seperti yang ditunjukkan di atas untuk method `createMicroservice()`, ditambah property `name` yang digunakan sebagai injection token. Baca selengkapnya tentang `ClientsModule` di [ringkasan microservices](/microservices/basics#klien-class-produser).

```typescript
@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'MATH_SERVICE',
        transport: Transport.RMQ,
        options: {
          urls: ['amqp://localhost:5672'],
          queue: 'cats_queue',
          queueOptions: {
            durable: false
          },
        },
      },
    ]),
  ]
  ...
})
```

Anda juga dapat membuat client dengan `ClientProxyFactory` atau `@Client()`, seperti yang dijelaskan di [ringkasan microservices](/microservices/basics#klien-class-produser).

#### Konteks

Dalam skenario yang lebih kompleks, Anda mungkin memerlukan informasi tambahan tentang request yang masuk. Saat menggunakan transporter RabbitMQ, Anda dapat mengakses objek `RmqContext`.

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: RmqContext) {
  console.log(`Pattern: ${context.getPattern()}`);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(`Pattern: ${context.getPattern()}`);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()` dan `RmqContext` diimpor dari package `@nestjs/microservices`.

Untuk mengakses pesan RabbitMQ asli (beserta `properties`, `fields`, dan `content`-nya), gunakan method `getMessage()` dari objek `RmqContext`:

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: RmqContext) {
  console.log(context.getMessage());
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(context.getMessage());
}
```

Untuk mendapatkan referensi ke [channel](https://www.rabbitmq.com/channels.html) RabbitMQ, gunakan method `getChannelRef()` dari objek `RmqContext`:

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: RmqContext) {
  console.log(context.getChannelRef());
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(context.getChannelRef());
}
```

#### Konfirmasi pesan

Untuk memastikan pesan tidak pernah hilang, RabbitMQ mendukung [konfirmasi pesan](https://www.rabbitmq.com/confirms.html). Consumer mengirimkan konfirmasi kembali untuk memberi tahu RabbitMQ bahwa pesan tertentu telah diterima dan diproses, sehingga RabbitMQ bebas menghapusnya. Jika consumer mati (channel-nya ditutup, koneksinya ditutup, atau koneksi TCP terputus) tanpa mengirimkan ack, RabbitMQ menganggap pesan belum sepenuhnya diproses dan memasukkannya kembali ke queue.

Secara default, transporter RabbitMQ tidak mengharapkan konfirmasi (`noAck` adalah `true`). Untuk mengaktifkan mode konfirmasi manual, atur property `noAck` ke `false`:

```typescript
options: {
  urls: ['amqp://localhost:5672'],
  queue: 'cats_queue',
  noAck: false,
  queueOptions: {
    durable: false
  },
},
```

Saat konfirmasi consumer manual diaktifkan, Anda harus mengirimkan konfirmasi dari worker untuk menandakan bahwa tugas telah selesai:

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: RmqContext) {
  const channel = context.getChannelRef();
  const originalMsg = context.getMessage();

  channel.ack(originalMsg);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  const channel = context.getChannelRef();
  const originalMsg = context.getMessage();

  channel.ack(originalMsg);
}
```

Ketika handler gagal, server membiarkan pesannya tidak terkonfirmasi. Pesan tersebut tetap menempati salah satu slot `prefetchCount` hingga channel ditutup, lalu broker akan mengirimkannya kembali, sehingga payload yang tidak pernah dapat ditangani akan terus kembali setiap kali koneksi tersambung ulang dan tidak pernah mencapai [dead letter exchange](https://www.rabbitmq.com/docs/dlx). Untuk mengirim pesan semacam itu ke dead letter, atur `nackOnInternalError` ke `true` (tersedia di `@nestjs/microservices` 12.6.1 ke atas):

```typescript
options: {
  urls: ['amqp://localhost:5672'],
  queue: 'orders',
  noAck: false,
  nackOnInternalError: true,
  queueOptions: {
    durable: true,
    arguments: { 'x-dead-letter-exchange': 'orders.dlx' },
  },
},
```

Dengan opsi ini aktif, server memanggil `nack(message, false, false)` ketika handler event atau request gagal dengan error internal: pengecualian selain `RpcException`, yang dijawab oleh exception filter default dengan "Internal server error". Pesan tidak dimasukkan kembali ke queue (requeue), sehingga dead letter exchange milik queue akan menerimanya, atau broker membuangnya jika queue tidak memilikinya. Request tetap menerima balasan error-nya. Opsi ini membiarkan hal lainnya seperti semula:

- `RpcException`, seperti "not found" dari handler atau "Forbidden resource" yang dilempar oleh guard, adalah error bisnis: pesan tetap tidak terkonfirmasi.
- Handler yang berhasil tetap mengonfirmasi pesannya sendiri.
- Pesan yang sudah dikonfirmasi atau ditolak oleh handler (atau interceptor) tidak diselesaikan untuk kedua kalinya, karena RabbitMQ akan menanggapinya dengan menutup channel.
- Exception filter kustom yang menjawab dengan payload-nya sendiri, alih-alih memanggil `super.catch()` dari `BaseRpcExceptionFilter`, tidak dihitung sebagai error internal.

> info **Petunjuk** Validation pipe melempar `BadRequestException`, yang bukan merupakan `RpcException`, sehingga payload yang gagal validasi akan dikirim ke dead letter: hal yang memang Anda inginkan untuk pesan bermasalah (poison message). Untuk memperlakukan kegagalan validasi sebagai error bisnis, berikan `exceptionFactory` pada pipe yang mengembalikan `RpcException`.

#### Pembuat record

Untuk mengonfigurasi opsi pesan, gunakan class `RmqRecordBuilder` (ini juga berfungsi untuk alur berbasis event). Misalnya, untuk mengatur property `headers` dan `priority`, gunakan method `setOptions()`:

```typescript
const message = ':cat:';
const record = new RmqRecordBuilder(message)
  .setOptions({
    headers: {
      ['x-version']: '1.0.0',
    },
    priority: 3,
  })
  .build();

this.client.send('replace-emoji', record).subscribe(...);
```

> info **Petunjuk** Class `RmqRecordBuilder` diekspor dari package `@nestjs/microservices`.

AMQP membawa beberapa property pesan sebagai string pendek, paling banyak 255 byte: `contentType`, `contentEncoding`, `correlationId`, `replyTo`, `expiration`, `messageId`, `type`, `userId` dan `appId`. Client akan menggagalkan `send()` atau `emit()` yang opsinya menetapkan nilai yang lebih panjang, atau, dengan `wildcards` atau `fanout` exchange, yang polanya (yang menjadi routing key) lebih panjang dari 255 byte. Server tidak membalas request yang `replyTo` atau `correlationId`-nya lebih panjang, dan mencatat error ke log.

Anda juga dapat membaca nilai-nilai ini di sisi server dengan mengakses `RmqContext`:

```typescript
@@filename()
@MessagePattern('replace-emoji')
replaceEmoji(@Payload() data: string, @Ctx() context: RmqContext): string {
  const { properties: { headers } } = context.getMessage();
  return headers['x-version'] === '1.0.0' ? '🐱' : '🐈';
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('replace-emoji')
replaceEmoji(data, context) {
  const { properties: { headers } } = context.getMessage();
  return headers['x-version'] === '1.0.0' ? '🐱' : '🐈';
}
```

Mulai NestJS v12.1.3, sebuah message handler juga dapat mengembalikan record. Nest mengirimkan data record sebagai balasan dan menerapkan opsi record (misalnya, property `headers` dan `priority`) ke pesan balasan:

```typescript
@MessagePattern('replace-emoji')
replaceEmoji() {
  return new RmqRecordBuilder(':cat:')
    .setOptions({
      headers: {
        ['x-version']: '1.0.0',
      },
      priority: 3,
    })
    .build();
}
```

Balasan selalu membawa correlation id dari request, sehingga client dapat mencocokkannya dengan request tersebut.

#### Pembaruan status instance

Untuk mendapatkan pembaruan real-time mengenai koneksi dan state dari instance driver di baliknya, lakukan subscribe ke stream `status`. Stream ini menyediakan pembaruan status yang spesifik untuk driver yang dipilih. Untuk driver RMQ, stream `status` memancarkan event `connected`, `disconnected`, `blocked`, dan `unblocked`.

```typescript
this.client.status.subscribe((status: RmqStatus) => {
  console.log(status);
});
```

> info **Petunjuk** Tipe `RmqStatus` diimpor dari package `@nestjs/microservices`.

Demikian pula, Anda dapat melakukan subscribe ke stream `status` milik server untuk menerima notifikasi tentang status server:

```typescript
const server = app.connectMicroservice<MicroserviceOptions>(...);
server.status.subscribe((status: RmqStatus) => {
  console.log(status);
});
```

#### Mendengarkan event RabbitMQ

Dalam beberapa kasus, Anda mungkin ingin mendengarkan event internal yang dipancarkan oleh microservice. Misalnya, Anda dapat mendengarkan event `error` untuk memicu operasi tambahan saat terjadi error. Untuk melakukannya, gunakan method `on()`:

```typescript
this.client.on('error', (err) => {
  console.error(err);
});
```

Demikian pula, Anda dapat mendengarkan event internal milik server:

```typescript
server.on<RmqEvents>('error', (err) => {
  console.error(err);
});
```

> info **Petunjuk** Tipe `RmqEvents` diimpor dari package `@nestjs/microservices`.

Mulai NestJS v12.1.2, listener yang didaftarkan dengan method `on()` milik client tetap terdaftar hingga Anda memanggil `close()`, sehingga listener tersebut juga terpasang ke koneksi baru yang dibuat client pada pemanggilan `send()` atau `emit()` berikutnya setelah upaya koneksi gagal. Pendaftaran tidak dideduplikasi, jadi daftarkan setiap listener sekali saja daripada mendaftarkannya kembali setelah upaya yang gagal.

#### Akses driver di baliknya

Untuk kasus penggunaan yang lebih lanjut, Anda mungkin perlu mengakses instance driver di baliknya, misalnya, untuk menutup koneksi secara manual atau menggunakan method spesifik driver. Namun, dalam sebagian besar kasus Anda **tidak perlu** mengakses driver secara langsung.

Untuk melakukannya, gunakan method `unwrap()`, yang mengembalikan instance driver di baliknya. Gunakan parameter tipe generik untuk menentukan tipe instance driver yang Anda harapkan.

```typescript
const managerRef =
  this.client.unwrap<import('amqp-connection-manager').AmqpConnectionManager>();
```

Demikian pula, Anda dapat mengakses instance driver di balik server:

```typescript
const managerRef =
  server.unwrap<import('amqp-connection-manager').AmqpConnectionManager>();
```

#### Wildcard

RabbitMQ mendukung penggunaan wildcard dalam routing key untuk memungkinkan routing pesan yang fleksibel. Wildcard `#` cocok dengan nol atau lebih kata, sedangkan wildcard `*` cocok dengan tepat satu kata.

Misalnya, routing key `cats.#` cocok dengan `cats`, `cats.meow`, dan `cats.meow.purr`. Routing key `cats.*` cocok dengan `cats.meow` tetapi tidak dengan `cats.meow.purr`.

Untuk mengaktifkan dukungan wildcard di microservice RabbitMQ Anda, atur opsi konfigurasi `wildcards` ke `true` di dalam objek opsi:

```typescript
const app = await NestFactory.createMicroservice<MicroserviceOptions>(
  AppModule,
  {
    transport: Transport.RMQ,
    options: {
      urls: ['amqp://localhost:5672'],
      queue: 'cats_queue',
      wildcards: true,
    },
  },
);
```

Dengan konfigurasi ini, Anda dapat menggunakan wildcard dalam routing key saat melakukan subscribe ke event dan pesan. Misalnya, untuk mendengarkan pesan dengan routing key `cats.#`:

```typescript
@MessagePattern('cats.#')
getCats(@Payload() data: { message: string }, @Ctx() context: RmqContext) {
  console.log(`Received message with routing key: ${context.getPattern()}`);

  return {
    message: 'Hello from the cats service!',
  }
}
```

Untuk mengirim pesan dengan routing key tertentu, gunakan method `send()` dari instance `ClientProxy`:

```typescript
this.client.send('cats.meow', { message: 'Meow!' }).subscribe((response) => {
  console.log(response);
});
```

Sebuah routing key menampung paling banyak 255 byte, sehingga pesan yang polanya lebih panjang dari 255 karakter tidak akan cocok dengan pola wildcard mana pun.
