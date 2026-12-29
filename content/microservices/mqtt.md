### MQTT

[MQTT](https://mqtt.org/) (Message Queuing Telemetry Transport) adalah protokol perpesanan sumber terbuka yang ringan dan dioptimalkan untuk latensi rendah. Protokol ini menyediakan cara yang skalabel dan hemat biaya untuk menghubungkan perangkat menggunakan model **publish/subscribe**. Sistem komunikasi yang dibangun di atas MQTT terdiri dari server penerbit, broker, dan satu atau lebih client. Protokol ini dirancang untuk perangkat dengan sumber daya terbatas serta untuk jaringan dengan bandwidth rendah, latensi tinggi, atau tidak andal.

#### Instalasi

Untuk mulai membangun microservice berbasis MQTT, pertama-tama instal package yang diperlukan:

```bash
$ npm i --save mqtt
```

#### Ringkasan

Untuk menggunakan transporter MQTT, teruskan objek opsi berikut ke method `createMicroservice()`:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.MQTT,
  options: {
    url: 'mqtt://localhost:1883',
  },
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.MQTT,
  options: {
    url: 'mqtt://localhost:1883',
  },
});
```

> info **Petunjuk** Enum `Transport` diimpor dari package `@nestjs/microservices`.

#### Opsi

Objek `options` bersifat khusus untuk transporter yang dipilih. Transporter <strong>MQTT</strong> mengekspos [opsi client MQTT.js](https://github.com/mqttjs/MQTT.js/#mqttclientstreambuilder-options), serta property `url`, `subscribeOptions` (lihat [Quality of Service](#quality-of-service-qos)), dan `userProperties` (lihat [record builders](#record-builder)). Pada server, property `maxConnectionAttempts` membatasi jumlah percobaan untuk membuat koneksi awal (nilai bawaan: `-1`, yaitu tidak terbatas). Batasan ini tidak berlaku untuk koneksi ulang setelah server berhasil terhubung.

Mulai NestJS v12.7, property `maxMessageSize` membatasi ukuran payload pesan dalam byte (nilai bawaan: `16777216`, yaitu 16 MiB). Server akan mencatat log dan melewati pesan yang lebih besar, sedangkan client akan membuang balasan yang lebih besar, sehingga request hanya gagal saat mengalami timeout. Atur nilainya menjadi `Infinity` untuk menghapus batasan tersebut.

Pada server, opsi `gracefulShutdown` mengaktifkan graceful shutdown: saat server ditutup, server terlebih dahulu berhenti berlangganan dari topiknya, lalu menunggu request dan event yang sedang ditangani selesai sebelum mengakhiri koneksinya (nilai bawaan: `false`). Opsi `gracePeriod` menentukan waktu tunggu maksimum dalam milidetik (nilai bawaan: `10000`). Dengan sesi persisten (`clean: false`, ditambah `sessionExpiryInterval` pada MQTT 5), berhenti berlangganan akan menghapus langganan dari sesi tersebut, sehingga pesan QoS 1 dan 2 yang dipublikasikan ke langganan non-shared saat instance dimulai ulang tidak akan diantrekan untuknya.

> info **Petunjuk** Handler yang mengembalikan stream yang tidak pernah selesai masih dianggap sedang ditangani, sehingga penutupan server akan memakan seluruh durasi `gracePeriod`.

#### Client

Seperti halnya transporter microservice lainnya, Anda memiliki <a href="/microservices/basics#client-producer-class">beberapa opsi</a> untuk membuat instance `ClientProxy` MQTT.

Salah satu cara untuk membuat instance adalah dengan menggunakan `ClientsModule`. Impor dan gunakan method `register()` miliknya untuk meneruskan objek opsi dengan property yang sama seperti yang ditunjukkan di atas untuk method `createMicroservice()`, ditambah property `name` untuk digunakan sebagai token injeksi. Baca selengkapnya mengenai `ClientsModule` di <a href="/microservices/basics#client-producer-class">bagian client pada ringkasan</a>.

```typescript
@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'MATH_SERVICE',
        transport: Transport.MQTT,
        options: {
          url: 'mqtt://localhost:1883',
        }
      },
    ]),
  ]
  ...
})
```

Anda juga dapat membuat client menggunakan `ClientProxyFactory` atau decorator `@Client()`. Keduanya dijelaskan di <a href="/microservices/basics#client-producer-class">bagian client pada ringkasan</a>.

#### Konteks

Dalam skenario yang lebih kompleks, Anda mungkin memerlukan informasi tambahan mengenai request yang masuk. Dengan transporter MQTT, Anda dapat mengakses objek `MqttContext`.

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: MqttContext) {
  console.log(`Topic: ${context.getTopic()}`);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(`Topic: ${context.getTopic()}`);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()`, dan `MqttContext` diimpor dari package `@nestjs/microservices`.

Untuk mengakses [packet](https://github.com/mqttjs/mqtt-packet) MQTT asli, gunakan method `getPacket()` dari objek `MqttContext`:

```typescript
@@filename()
@MessagePattern('notifications')
getNotifications(@Payload() data: number[], @Ctx() context: MqttContext) {
  console.log(context.getPacket());
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('notifications')
getNotifications(data, context) {
  console.log(context.getPacket());
}
```

#### Wildcard

Sebuah subscription dapat menargetkan topic eksplisit, atau dapat menyertakan wildcard. Dua wildcard tersedia: `+` mencocokkan satu level topic, dan `#` mencocokkan beberapa level topic.

```typescript
@@filename()
@MessagePattern('sensors/+/temperature/+')
getTemperature(@Ctx() context: MqttContext) {
  console.log(`Topic: ${context.getTopic()}`);
}
@@switch
@Bind(Ctx())
@MessagePattern('sensors/+/temperature/+')
getTemperature(context) {
  console.log(`Topic: ${context.getTopic()}`);
}
```

#### Quality of Service (QoS)

Secara bawaan, subscription yang dibuat dengan decorator `@MessagePattern()` dan `@EventPattern()` menggunakan QoS 0. Jika Anda memerlukan QoS yang lebih tinggi, atur secara global dengan blok `subscribeOptions` saat membuat koneksi:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.MQTT,
  options: {
    url: 'mqtt://localhost:1883',
    subscribeOptions: {
      qos: 2
    },
  },
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.MQTT,
  options: {
    url: 'mqtt://localhost:1883',
    subscribeOptions: {
      qos: 2
    },
  },
});
```

#### QoS per-pattern

Anda dapat menimpa QoS subscription untuk pattern individual dengan meneruskan property `qos` di dalam objek extras, argumen kedua dari decorator `@MessagePattern()` atau `@EventPattern()`. Pattern tanpa `qos` sendiri akan menggunakan nilai global `subscribeOptions.qos`.

```typescript
@@filename()
@EventPattern('critical-events', { qos: 2 })
handleCriticalEvent(@Payload() data: any) {
  // This subscription uses QoS 2
}

@EventPattern('metrics', { qos: 0 })
handleMetrics(@Payload() data: any) {
  // This subscription uses QoS 0
}
@@switch
@Bind(Payload())
@EventPattern('critical-events', { qos: 2 })
handleCriticalEvent(data) {
  // This subscription uses QoS 2
}

@Bind(Payload())
@EventPattern('metrics', { qos: 0 })
handleMetrics(data) {
  // This subscription uses QoS 0
}
```

#### Record builder

Untuk mengonfigurasi opsi pesan (menyesuaikan level QoS, mengatur flag Retain atau DUP, atau menambahkan property ke payload), gunakan class `MqttRecordBuilder`. Sebagai contoh, record berikut mengatur QoS ke `1` dengan method `setQoS()` dan menambahkan user property dengan method `setProperties()`:

```typescript
const userProperties = { 'x-version': '1.0.0' };
const record = new MqttRecordBuilder(':cat:')
  .setProperties({ userProperties })
  .setQoS(1)
  .build();
client.send('replace-emoji', record).subscribe(...);
```

> info **Petunjuk** Class `MqttRecordBuilder` diekspor dari package `@nestjs/microservices`.

Di sisi server, Anda dapat membaca opsi ini melalui `MqttContext`:

```typescript
@@filename()
@MessagePattern('replace-emoji')
replaceEmoji(@Payload() data: string, @Ctx() context: MqttContext): string {
  const { properties: { userProperties } } = context.getPacket();
  return userProperties['x-version'] === '1.0.0' ? '🐱' : '🐈';
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('replace-emoji')
replaceEmoji(data, context) {
  const { properties: { userProperties } } = context.getPacket();
  return userProperties['x-version'] === '1.0.0' ? '🐱' : '🐈';
}
```

Untuk mengonfigurasi user property bagi semua request yang dikirim oleh client, teruskan sebagai opsi ke `ClientProxyFactory`:

```typescript
import { Module } from '@nestjs/common';
import { ClientProxyFactory, Transport } from '@nestjs/microservices';

@Module({
  providers: [
    {
      provide: 'API_v1',
      useFactory: () =>
        ClientProxyFactory.create({
          transport: Transport.MQTT,
          options: {
            url: 'mqtt://localhost:1883',
            userProperties: { 'x-version': '1.0.0' },
          },
        }),
    },
  ],
})
export class ApiModule {}
```

Mulai dari NestJS v12.1.3, message handler juga dapat mengembalikan sebuah record. Nest mengirimkan data record sebagai balasan dan menerapkan opsi record (misalnya, level QoS dan property) ke pesan balasan:

```typescript
@MessagePattern('replace-emoji')
replaceEmoji() {
  return new MqttRecordBuilder(':cat:')
    .setProperties({ userProperties: { 'x-version': '1.0.0' } })
    .setQoS(1)
    .build();
}
```

#### Pembaruan status instance

Untuk mendapatkan pembaruan real-time mengenai koneksi dan status dari instance driver di baliknya, lakukan subscribe ke stream `status`. Stream ini menyediakan pembaruan status khusus untuk driver yang dipilih. Untuk driver MQTT, stream `status` memancarkan event `connected`, `disconnected`, `reconnecting`, dan `closed`.

```typescript
this.client.status.subscribe((status: MqttStatus) => {
  console.log(status);
});
```

> info **Petunjuk** Tipe `MqttStatus` diimpor dari package `@nestjs/microservices`.

Demikian pula, Anda dapat melakukan subscribe ke stream `status` server untuk menerima notifikasi mengenai status server.

```typescript
const server = app.connectMicroservice<MicroserviceOptions>(...);
server.status.subscribe((status: MqttStatus) => {
  console.log(status);
});
```

#### Mendengarkan event MQTT

Dalam beberapa kasus, Anda mungkin ingin mendengarkan event internal yang dipancarkan oleh microservice. Misalnya, Anda dapat mendengarkan event `error` untuk memicu operasi tambahan saat terjadi kesalahan. Untuk melakukan ini, gunakan method `on()`, seperti ditunjukkan di bawah ini:

```typescript
this.client.on('error', (err) => {
  console.error(err);
});
```

Demikian pula, Anda dapat mendengarkan event internal server:

```typescript
server.on<MqttEvents>('error', (err) => {
  console.error(err);
});
```

> info **Petunjuk** Tipe `MqttEvents` diimpor dari package `@nestjs/microservices`.

Mulai dari NestJS v12.1.2, listener yang didaftarkan dengan method `on()` milik client tetap terdaftar hingga Anda memanggil `close()`, sehingga listener tersebut juga dilampirkan ke client MQTT baru yang dibuat pada pemanggilan `send()` atau `emit()` berikutnya setelah yang sebelumnya ditutup tanpa melakukan reconnect (misalnya, ketika `reconnectPeriod` bernilai `0`). Pendaftaran tidak dideduplikasi, jadi daftarkan setiap listener satu kali alih-alih mendaftarkannya kembali dari callback atau setelah setiap reconnect.

#### Akses driver di baliknya

Untuk kasus penggunaan yang lebih lanjut, Anda mungkin perlu mengakses instance driver di baliknya, misalnya untuk menutup koneksi secara manual atau menggunakan method khusus driver. Namun, dalam sebagian besar kasus, Anda **seharusnya tidak perlu** mengakses driver secara langsung.

Untuk melakukannya, gunakan method `unwrap()`, yang mengembalikan instance driver di baliknya. Parameter tipe generik menentukan tipe instance driver yang Anda harapkan.

```typescript
const mqttClient = this.client.unwrap<import('mqtt').MqttClient>();
```

Demikian pula, Anda dapat mengakses instance driver di balik server:

```typescript
const mqttClient = server.unwrap<import('mqtt').MqttClient>();
```
