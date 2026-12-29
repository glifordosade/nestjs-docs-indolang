### Kafka

[Kafka](https://kafka.apache.org/) adalah platform streaming terdistribusi sumber terbuka dengan tiga kemampuan utama:

- Memublikasikan dan berlangganan (publish and subscribe) ke stream record, serupa dengan message queue atau sistem perpesanan enterprise.
- Menyimpan stream record secara tahan lama dan toleran terhadap kesalahan (fault-tolerant).
- Memproses stream record saat terjadi.

Proyek Kafka bertujuan untuk menyediakan platform terpadu dengan throughput tinggi dan latensi rendah untuk menangani umpan data waktu nyata. Platform ini terintegrasi dengan Apache Storm dan Spark untuk analisis data streaming waktu nyata.

#### Instalasi

Untuk mulai membangun microservice berbasis Kafka, pasang terlebih dahulu package yang diperlukan:

```bash
$ npm i --save kafkajs
```

#### Ringkasan

Seperti implementasi layer transport microservice Nest lainnya, Anda memilih transporter Kafka menggunakan property `transport` pada objek opsi yang diteruskan ke method `createMicroservice()`, bersama dengan property `options` opsional, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.KAFKA,
  options: {
    client: {
      brokers: ['localhost:9092'],
    }
  }
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.KAFKA,
  options: {
    client: {
      brokers: ['localhost:9092'],
    }
  }
});
```

> info **Petunjuk** Enum `Transport` diimpor dari package `@nestjs/microservices`.

#### Opsi

Property `options` bersifat spesifik terhadap transporter yang dipilih. Transporter <strong>Kafka</strong> mengekspos property berikut.

<table>
  <tr>
    <td><code>client</code></td>
    <td>Opsi konfigurasi client (lihat
      <a
        href="https://kafka.js.org/docs/configuration"
        rel="nofollow"
        target="_blank"
        >konfigurasi client KafkaJS</a
      >)</td>
  </tr>
  <tr>
    <td><code>consumer</code></td>
    <td>Opsi konfigurasi consumer (lihat
      <a
        href="https://kafka.js.org/docs/consuming#a-name-options-a-options"
        rel="nofollow"
        target="_blank"
        >opsi consumer KafkaJS</a
      >)</td>
  </tr>
  <tr>
    <td><code>run</code></td>
    <td>Opsi yang diteruskan ke method <code>run()</code> milik consumer (lihat
      <a
        href="https://kafka.js.org/docs/consuming"
        rel="nofollow"
        target="_blank"
        >mengonsumsi pesan KafkaJS</a
      >)</td>
  </tr>
  <tr>
    <td><code>subscribe</code></td>
    <td>Opsi yang diteruskan ke method <code>subscribe()</code> milik consumer, kecuali <code>topics</code>, yang diturunkan Nest dari pola yang terdaftar (lihat
      <a
        href="https://kafka.js.org/docs/consuming#frombeginning"
        rel="nofollow"
        target="_blank"
        >KafkaJS fromBeginning</a
      >)</td>
  </tr>
  <tr>
    <td><code>producer</code></td>
    <td>Opsi konfigurasi producer (lihat
      <a
        href="https://kafka.js.org/docs/producing#options"
        rel="nofollow"
        target="_blank"
        >opsi producer KafkaJS</a
      >)</td>
  </tr>
  <tr>
    <td><code>send</code></td>
    <td>Opsi yang diteruskan ke method <code>send()</code> milik producer, kecuali <code>topic</code> dan <code>messages</code> (lihat
      <a
        href="https://kafka.js.org/docs/producing#options"
        rel="nofollow"
        target="_blank"
        >menghasilkan pesan KafkaJS</a
      >)</td>
  </tr>
  <tr>
    <td><code>parser</code></td>
    <td>Opsi parser yang mendekode pesan masuk: <code>keepBinary</code> meneruskan nilai pesan ke handler sebagai buffer alih-alih mendekodenya (<code>boolean</code>), dan <code>maxMessageSize</code> adalah ukuran dalam byte, setelah dekompresi, yang di atas batas tersebut pesan akan dilewati alih-alih didekode. Default-nya adalah <code>16777216</code> (16 MiB) (<code>number</code>)</td>
  </tr>
  <tr>
    <td><code>producerOnlyMode</code></td>
    <td>Khusus client. Melewati pendaftaran grup consumer sehingga client hanya bertindak sebagai producer (<code>boolean</code>)</td>
  </tr>
  <tr>
    <td><code>postfixId</code></td>
    <td>Akhiran yang ditambahkan ke nilai <code>clientId</code> dan <code>groupId</code>. Default-nya adalah <code>'-server'</code> pada server dan <code>'-client'</code> pada client (<code>string</code>)</td>
  </tr>
  <tr>
    <td><code>gracePeriod</code></td>
    <td>Khusus server. Waktu terlama dalam milidetik saat menutup server menunggu, setelah consumer-nya berhenti, balasan yang masih dikirim sebelum memutus koneksi producer-nya. Atur ke <code>0</code> untuk langsung memutus koneksi. Default-nya adalah <code>10000</code> (<code>number</code>)</td>
  </tr>
</table>

> info **Petunjuk** Consumer hanya berhenti setelah event handler yang sedang berjalan selesai dan setiap request yang sedang ditangani telah menghasilkan balasan pertamanya; `gracePeriod` tidak membatasi waktu tunggu tersebut. Request handler yang mengembalikan stream yang tidak pernah selesai kemudian akan menghabiskan seluruh `gracePeriod`.

#### Client

Kafka sedikit berbeda dari transporter microservice lainnya: alih-alih tipe `ClientProxy`, Anda menggunakan `ClientKafkaProxy`.

Seperti transporter microservice lainnya, Anda memiliki [beberapa opsi](/microservices/basics#klien-class-produser) untuk membuat instance `ClientKafkaProxy`.

Salah satu opsinya adalah `ClientsModule`. Impor module tersebut dan gunakan method `register()`-nya untuk meneruskan objek opsi dengan property yang sama seperti yang ditunjukkan di atas untuk method `createMicroservice()`, ditambah property `name` yang digunakan sebagai token injeksi. Lihat [bagian client pada ringkasan microservice](/microservices/basics#klien-class-produser) untuk mempelajari lebih lanjut tentang `ClientsModule`.

```typescript
@Module({
  imports: [
    ClientsModule.register([
      {
        name: 'HERO_SERVICE',
        transport: Transport.KAFKA,
        options: {
          client: {
            clientId: 'hero',
            brokers: ['localhost:9092'],
          },
          consumer: {
            groupId: 'hero-consumer'
          }
        }
      },
    ]),
  ]
  ...
})
```

Anda juga dapat membuat client dengan `ClientProxyFactory` atau decorator `@Client()`, yang keduanya dijelaskan dalam [ringkasan microservice](/microservices/basics#klien-class-produser).

Gunakan decorator `@Client()` sebagai berikut:

```typescript
@Client({
  transport: Transport.KAFKA,
  options: {
    client: {
      clientId: 'hero',
      brokers: ['localhost:9092'],
    },
    consumer: {
      groupId: 'hero-consumer'
    }
  }
})
client: ClientKafkaProxy;
```

#### Pola pesan

Pola pesan microservice Kafka menggunakan dua topik untuk saluran request dan balasan (reply). Method `ClientKafkaProxy.send()` mengirim pesan dengan [alamat pengirim kembali](https://www.enterpriseintegrationpatterns.com/patterns/messaging/ReturnAddress.html) dengan mengaitkan [correlation id](https://www.enterpriseintegrationpatterns.com/patterns/messaging/CorrelationIdentifier.html), topik balasan, dan partisi balasan dengan pesan request. Hal ini mengharuskan instance `ClientKafkaProxy` berlangganan topik balasan dan ditetapkan ke setidaknya satu partisi sebelum mengirim pesan.

Akibatnya, Anda memerlukan setidaknya satu partisi topik balasan untuk setiap aplikasi Nest yang berjalan. Misalnya, jika Anda menjalankan 4 aplikasi Nest tetapi topik balasan hanya memiliki 3 partisi, 1 dari aplikasi Nest tersebut akan gagal saat mencoba mengirim pesan.

Saat instance `ClientKafkaProxy` baru diluncurkan, mereka bergabung dengan grup consumer dan berlangganan topik masing-masing. Hal ini memicu penyeimbangan ulang (rebalance) partisi topik yang ditetapkan ke consumer dalam grup.

Biasanya, partisi topik ditetapkan menggunakan round-robin assigner, yang menetapkan partisi topik ke sekumpulan consumer yang diurutkan berdasarkan nama consumer yang ditetapkan secara acak saat aplikasi diluncurkan. Namun, saat consumer baru bergabung dengan grup consumer, posisinya bisa berada di mana saja dalam kumpulan tersebut. Consumer yang sudah ada sebelumnya yang berada setelah consumer baru kemudian dapat diberi partisi yang berbeda, dan consumer tersebut kehilangan pesan response dari request yang dikirim sebelum rebalance.

Untuk mencegah consumer `ClientKafkaProxy` kehilangan pesan response, Nest menggunakan partition assigner kustom bawaan. Selama rebalance, ia membiarkan setiap consumer yang ada tetap menyimpan partisi balasan yang sebelumnya ditetapkan padanya, dan mendistribusikan sisa partisi ke consumer lain.

#### Pola ekspresi reguler

KafkaJS mendukung berlangganan topik menggunakan ekspresi reguler. Mulai dari NestJS v12, Anda dapat meneruskan `RegExp` secara langsung ke `@MessagePattern()` atau `@EventPattern()`. Nest mempertahankan pola tersebut, meneruskannya ke pemanggilan `subscribe()` KafkaJS, dan beralih ke pencocokan ekspresi reguler saat menyelesaikan handler untuk topik yang masuk.

```typescript
@@filename()
@EventPattern(/^hero\..+$/)
handleHeroEvents(@Payload() data: any, @Ctx() context: KafkaContext) {
  console.log(`Topic: ${context.getTopic()}`);
}
@@switch
@Bind(Payload(), Ctx())
@EventPattern(/^hero\..+$/)
handleHeroEvents(data, context) {
  console.log(`Topic: ${context.getTopic()}`);
}
```

Ini mendaftarkan handler ke setiap topik yang cocok dengan ekspresi tersebut (`hero.kill.dragon`, `hero.rescue.villager`, dan seterusnya) tanpa mendaftarkan masing-masing secara eksplisit. Gunakan `context.getTopic()` untuk mengetahui topik mana yang mengirimkan pesan.

> info **Petunjuk** Pola ekspresi reguler adalah kemampuan khusus Kafka; transporter lain tetap mencocokkan pola berdasarkan nilai yang persis sama. Nest mengatur ulang `lastIndex` sebelum mencocokkan, sehingga ekspresi global (`/g`) dan sticky (`/y`) tidak menghasilkan kegagalan pencocokan berbasis state.

#### Langganan response pesan

> warning **Catatan** Bagian ini hanya relevan jika Anda menggunakan gaya pesan [request-response](/microservices/basics#request-response) (decorator `@MessagePattern()` dan method `ClientKafkaProxy.send()`). Berlangganan topik response tidak diperlukan untuk komunikasi [berbasis event](/microservices/basics#berbasis-event) (decorator `@EventPattern()` dan method `ClientKafkaProxy.emit()`).

`ClientKafkaProxy` menyediakan method `subscribeToResponseOf()`, yang menerima nama topik request sebagai argumen dan menambahkan nama topik balasan yang diturunkan ke kumpulan topik balasan. Method ini diperlukan saat mengimplementasikan pola pesan.

```typescript
@@filename(heroes.controller)
onModuleInit() {
  this.client.subscribeToResponseOf('hero.kill.dragon');
}
```

Jika instance `ClientKafkaProxy` dibuat secara async, panggil method `subscribeToResponseOf()` sebelum memanggil method `connect()`.

```typescript
@@filename(heroes.controller)
async onModuleInit() {
  this.client.subscribeToResponseOf('hero.kill.dragon');
  await this.client.connect();
}
```

#### Pesan masuk

Nest menerima pesan Kafka yang masuk sebagai objek dengan property `key`, `value`, dan `headers` yang nilainya bertipe `Buffer`. Nest mem-parse nilai-nilai ini dengan mengonversi buffer menjadi string. Jika sebuah string "mirip objek" (yaitu dimulai dengan kurung kurawal atau kurung siku), Nest mencoba mem-parse-nya sebagai JSON, kecuali untuk header `kafka_correlationId`, `kafka_replyTopic`, dan `kafka_replyPartition` yang digunakannya untuk merutekan balasan, yang selalu dipertahankan sebagai string. `value` kemudian diteruskan ke handler terkait.

Nest tidak mendekode pesan yang lebih besar dari 16 MiB setelah dekompresi, dengan menghitung key, header, dan, kecuali `parser.keepBinary` diatur, value-nya. Nest mencatat log dan melewati pesan tersebut, sehingga offset-nya di-commit, dan `ClientKafkaProxy` menggagalkan request yang dijawab oleh balasan tersebut. Untuk mengubah batasnya, atur opsi `parser.maxMessageSize`. Nilai yang bukan angka, seperti `NaN` yang dihasilkan `Number()` dari variabel lingkungan yang belum diatur, akan mendapatkan nilai default.

Nest tidak menjawab request yang header `kafka_correlationId`-nya lebih panjang dari 256 karakter. Nest mencatat log error dan membuang pesan tersebut, sehingga offset-nya di-commit.

#### Pesan keluar

Nest melakukan serialisasi pesan Kafka yang keluar sebelum memublikasikan event atau mengirim pesan. Serialisasi berlaku untuk argumen yang diteruskan ke method `emit()` dan `send()` milik `ClientKafkaProxy`, serta untuk nilai yang dikembalikan dari method `@MessagePattern()`. Nest mengonversi nilai yang bukan string atau buffer menjadi string menggunakan `JSON.stringify()` atau method prototype `toString()`.

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesController {
  @MessagePattern('hero.kill.dragon')
  killDragon(@Payload() message: KillDragonMessage): any {
    const dragonId = message.dragonId;
    const items = [
      { id: 1, name: 'Mythical Sword' },
      { id: 2, name: 'Key to Dungeon' },
    ];
    return items;
  }
}
```

> info **Petunjuk** `@Payload()` diimpor dari package `@nestjs/microservices`.

Anda juga dapat memberikan key pada pesan keluar dengan meneruskan objek yang memiliki property `key` dan `value`. Pemberian key pada pesan penting untuk memenuhi [persyaratan co-partitioning](https://docs.confluent.io/current/ksql/docs/developer-guide/partition-data.html#co-partitioning-requirements).

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesController {
  @MessagePattern('hero.kill.dragon')
  killDragon(@Payload() message: KillDragonMessage): any {
    const realm = 'Nest';
    const heroId = message.heroId;
    const dragonId = message.dragonId;

    const items = [
      { id: 1, name: 'Mythical Sword' },
      { id: 2, name: 'Key to Dungeon' },
    ];

    return {
      headers: {
        realm
      },
      key: heroId,
      value: items
    }
  }
}
```

Pesan yang diteruskan dalam format ini juga dapat berisi header kustom yang diatur pada property `headers`. Nilai header harus bertipe `string` atau `Buffer`, dan sebuah pesan dapat membawa paling banyak 10.000 header, dengan nilai array dihitung satu kali per item. Nest tidak mengirim pesan yang melebihi batas tersebut: `emit()` dan `send()` akan gagal, dan balasan `@MessagePattern()` dicatat di log lalu dibuang.

```typescript
@@filename(heroes.controller)
@Controller()
export class HeroesController {
  @MessagePattern('hero.kill.dragon')
  killDragon(@Payload() message: KillDragonMessage): any {
    const realm = 'Nest';
    const heroId = message.heroId;
    const dragonId = message.dragonId;

    const items = [
      { id: 1, name: 'Mythical Sword' },
      { id: 2, name: 'Key to Dungeon' },
    ];

    return {
      headers: {
        kafka_nestRealm: realm
      },
      key: heroId,
      value: items
    }
  }
}
```

#### Berbasis event

Meskipun method request-response ideal untuk bertukar pesan antar layanan, method tersebut kurang cocok ketika gaya pesan Anda berbasis event (yang ideal untuk Kafka), yaitu ketika Anda ingin mempublikasikan event **tanpa menunggu response**. Dalam kasus tersebut, Anda tentu tidak menginginkan overhead dalam memelihara dua topik yang dibutuhkan oleh request-response.

Lihat [Ringkasan: Berbasis event](/microservices/basics#berbasis-event) dan [Ringkasan: Mempublikasikan event](/microservices/basics#mempublikasikan-event) untuk mempelajari lebih lanjut.

#### Konteks

Pada skenario yang lebih kompleks, Anda mungkin memerlukan informasi tambahan mengenai request yang masuk. Saat menggunakan transporter Kafka, Anda dapat mengakses objek `KafkaContext`.

```typescript
@@filename()
@MessagePattern('hero.kill.dragon')
killDragon(@Payload() message: KillDragonMessage, @Ctx() context: KafkaContext) {
  console.log(`Topic: ${context.getTopic()}`);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('hero.kill.dragon')
killDragon(message, context) {
  console.log(`Topic: ${context.getTopic()}`);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()` dan `KafkaContext` diimpor dari package `@nestjs/microservices`.

Untuk mengakses objek `IncomingMessage` Kafka asli, gunakan method `getMessage()` dari objek `KafkaContext`, sebagai berikut:

```typescript
@@filename()
@MessagePattern('hero.kill.dragon')
killDragon(@Payload() message: KillDragonMessage, @Ctx() context: KafkaContext) {
  const originalMessage = context.getMessage();
  const partition = context.getPartition();
  const { headers, timestamp } = originalMessage;
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('hero.kill.dragon')
killDragon(message, context) {
  const originalMessage = context.getMessage();
  const partition = context.getPartition();
  const { headers, timestamp } = originalMessage;
}
```

Objek `IncomingMessage` memenuhi interface berikut:

```typescript
interface IncomingMessage {
  topic: string;
  partition: number;
  timestamp: string;
  size: number;
  attributes: number;
  offset: string;
  key: any;
  value: any;
  headers: Record<string, any>;
}
```

Jika handler Anda membutuhkan waktu lama untuk memproses setiap pesan, pertimbangkan untuk menggunakan callback `heartbeat`. Untuk mendapatkan fungsi `heartbeat`, gunakan method `getHeartbeat()` dari `KafkaContext`, sebagai berikut:

```typescript
@@filename()
@MessagePattern('hero.kill.dragon')
async killDragon(@Payload() message: KillDragonMessage, @Ctx() context: KafkaContext) {
  const heartbeat = context.getHeartbeat();

  // Do some slow processing
  await doWorkPart1();

  // Send heartbeat to not exceed the sessionTimeout
  await heartbeat();

  // Do some slow processing again
  await doWorkPart2();
}
```

#### Konvensi penamaan

Komponen microservice Kafka menambahkan deskripsi peran ke opsi `client.clientId` dan `consumer.groupId` untuk mencegah tabrakan antara komponen client dan server microservice Nest. Secara bawaan, komponen `ClientKafkaProxy` menambahkan `-client` dan komponen `ServerKafka` menambahkan `-server` pada kedua opsi tersebut. Komentar di bawah ini menunjukkan bagaimana nilai yang diberikan ditransformasikan.

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.KAFKA,
  options: {
    client: {
      clientId: 'hero', // hero-server
      brokers: ['localhost:9092'],
    },
    consumer: {
      groupId: 'hero-consumer' // hero-consumer-server
    },
  }
});
```

Dan untuk client:

```typescript
@@filename(heroes.controller)
@Client({
  transport: Transport.KAFKA,
  options: {
    client: {
      clientId: 'hero', // hero-client
      brokers: ['localhost:9092'],
    },
    consumer: {
      groupId: 'hero-consumer' // hero-consumer-client
    }
  }
})
client: ClientKafkaProxy;
```

> info **Petunjuk** Untuk mengubah akhiran yang ditambahkan, atur opsi `postfixId`. Untuk kustomisasi lebih lanjut pada konvensi penamaan client dan consumer, turunkan class `ClientKafka` dan `ServerKafka` pada custom provider Anda sendiri dan override constructor-nya.

Karena pola pesan microservice Kafka menggunakan dua topik untuk saluran request dan reply, pola reply diturunkan dari topik request. Secara bawaan, nama topik reply adalah nama topik request yang ditambahkan `.reply`.

```typescript
@@filename(heroes.controller)
onModuleInit() {
  this.client.subscribeToResponseOf('hero.get'); // hero.get.reply
}
```

> info **Petunjuk** Untuk menyesuaikan konvensi penamaan topik reply, turunkan class `ClientKafka` pada custom provider Anda sendiri dan override method `getResponsePatternName()`.

#### Exception yang dapat diulang

Seperti pada transporter lainnya, exception yang tidak tertangani secara otomatis dikonversi ke format yang "ramah pengguna". Namun, pada beberapa kasus khusus Anda mungkin ingin melewati mekanisme ini dan membiarkan driver `kafkajs` yang mengonsumsi exception tersebut. Melempar exception saat memproses pesan menginstruksikan `kafkajs` untuk **mengulanginya** (mengirimkannya kembali), yang berarti meskipun message (atau event) handler telah dipicu, offset tidak akan di-commit ke Kafka.

> warning **Peringatan** Untuk event handler (komunikasi berbasis event), semua exception yang tidak tertangani dianggap sebagai **exception yang dapat diulang** secara bawaan.

Untuk message handler, gunakan class khusus `KafkaRetriableException`, sebagai berikut:

```typescript
throw new KafkaRetriableException('...');
```

> info **Petunjuk** Class `KafkaRetriableException` diekspor dari package `@nestjs/microservices`.

> warning **Peringatan** Nest menangani pesan sebagai request hanya ketika pesan tersebut membawa header `kafka_correlationId` dan `kafka_replyTopic` yang ditambahkan oleh `ClientKafkaProxy.send()`. Pesan lain, seperti yang ditulis oleh producer selain Nest, ditangani sebagai event, bahkan ketika mencapai handler `@MessagePattern()`: exception yang tidak tertanganinya dapat diulang, dan pesan berikutnya dari partisi hanya diproses setelah stream yang dikembalikan oleh handler selesai. Untuk topik yang ditulis oleh producer lain, pastikan message handler mengembalikan stream yang selesai, dan tangani pesan yang tidak dapat diproses alih-alih melempar exception, kecuali pesan tersebut memang harus dikirim ulang.

#### Penanganan exception kustom

Selain mekanisme penanganan error bawaan, Anda dapat membuat exception filter kustom untuk event Kafka guna mengelola logika percobaan ulang. Misalnya, filter di bawah ini melewati event bermasalah setelah sejumlah percobaan ulang yang dapat dikonfigurasi:

```typescript
import { Catch, ArgumentsHost, ExceptionFilter, Logger } from '@nestjs/common';
import { KafkaContext } from '@nestjs/microservices';
import type { Producer } from 'kafkajs';

@Catch()
export class KafkaMaxRetryExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(KafkaMaxRetryExceptionFilter.name);

  constructor(
    private readonly producer: Producer,
    private readonly maxRetries: number,
    // Optional custom function executed when max retries are exceeded
    private readonly skipHandler?: (message: any) => Promise<void>,
  ) {}

  async catch(exception: unknown, host: ArgumentsHost) {
    const kafkaContext = host.switchToRpc().getContext<KafkaContext>();
    const message = kafkaContext.getMessage();
    const currentRetryCount = this.getRetryCountFromContext(kafkaContext);

    if (currentRetryCount >= this.maxRetries) {
      this.logger.warn(
        `Max retries (${
          this.maxRetries
        }) exceeded for message: ${JSON.stringify(message)}`,
      );

      if (this.skipHandler) {
        try {
          await this.skipHandler(message);
        } catch (err) {
          this.logger.error('Error in skipHandler:', err);
        }
      }

      try {
        await this.commitOffset(kafkaContext);
      } catch (commitError) {
        this.logger.error('Failed to commit offset:', commitError);
      }
      return; // Stop propagating the exception
    }

    // Republish the message to the same topic with incremented retry count
    try {
      await this.republishWithRetry(kafkaContext, currentRetryCount + 1);
      await this.commitOffset(kafkaContext);
    } catch (republishError) {
      this.logger.error(
        'Failed to republish message for retry:',
        republishError,
      );
      // Rethrow so that KafkaJS retries the message
      throw exception;
    }
  }

  private getRetryCountFromContext(context: KafkaContext): number {
    const headers = context.getMessage().headers || {};
    const retryHeader = headers['retry-count'];
    if (!retryHeader) {
      return 0;
    }
    // Header values are Buffers, so convert to string first
    const value = Buffer.isBuffer(retryHeader)
      ? retryHeader.toString()
      : String(retryHeader);
    return parseInt(value, 10) || 0;
  }

  private async republishWithRetry(
    context: KafkaContext,
    retryCount: number,
  ): Promise<void> {
    const topic = context.getTopic();
    const message = context.getMessage();
    // getMessage() returns the message as Nest parsed it: a key, value or
    // header that reads as JSON is an object there, and kafkajs sends only
    // strings and Buffers, so turn those back into JSON
    const toKafka = (value: unknown): string | Buffer | null =>
      value == null
        ? null
        : typeof value === 'string' || Buffer.isBuffer(value)
          ? value
          : JSON.stringify(value);
    const headers = Object.fromEntries(
      Object.entries(message.headers ?? {}).map(([name, value]) => [
        name,
        // A header that is repeated is an array of its values
        Array.isArray(value) ? value.map(toKafka) : toKafka(value),
      ]),
    );

    await this.producer.send({
      topic,
      messages: [
        {
          key: toKafka(message.key),
          value: toKafka(message.value),
          headers: {
            ...headers,
            'retry-count': retryCount.toString(),
          },
        },
      ],
    });
  }

  private async commitOffset(context: KafkaContext): Promise<void> {
    const consumer = context.getConsumer();
    if (!consumer) {
      throw new Error('Consumer instance is not available from KafkaContext.');
    }

    const topic = context.getTopic();
    const partition = context.getPartition();
    const message = context.getMessage();
    const offset = message.offset;

    if (!topic || partition === undefined || offset === undefined) {
      throw new Error(
        'Incomplete Kafka message context for committing offset.',
      );
    }

    await consumer.commitOffsets([
      {
        topic,
        partition,
        // When committing an offset, commit the next number (i.e., current offset + 1)
        offset: (Number(offset) + 1).toString(),
      },
    ]);
  }
}
```

Filter ini mencoba ulang pemrosesan event Kafka hingga jumlah maksimum yang dapat dikonfigurasi. Ketika terjadi exception, filter ini mempublikasikan ulang pesan ke topik yang sama dengan header `retry-count` yang dinaikkan, lalu melakukan commit pada offset saat ini. Setelah jumlah maksimum percobaan ulang tercapai, filter ini memanggil `skipHandler` kustom (jika disediakan) dan melakukan commit pada offset, sehingga melewati event yang bermasalah. Hal ini memungkinkan event berikutnya diproses tanpa gangguan.

Anda dapat mendaftarkan filter ini secara global atau pada level controller. Filter ini membutuhkan instance Kafka producer:

```typescript
@@filename(kafka-retry.filter)
import { Inject, Injectable } from '@nestjs/common';
import type { Producer } from 'kafkajs';

@Injectable()
export class AppKafkaRetryFilter extends KafkaMaxRetryExceptionFilter {
  constructor(@Inject('KAFKA_PRODUCER') producer: Producer) {
    super(producer, 5); // maxRetries = 5
  }
}
@@switch
import { Inject, Injectable } from '@nestjs/common';

@Injectable()
export class AppKafkaRetryFilter extends KafkaMaxRetryExceptionFilter {
  constructor(@Inject('KAFKA_PRODUCER') producer) {
    super(producer, 5); // maxRetries = 5
  }
}
```

```typescript
@@filename(my-event.handler)
@Controller()
@UseFilters(AppKafkaRetryFilter)
export class MyEventHandler {
  @EventPattern('your-topic')
  async handleEvent(@Payload() data: any, @Ctx() context: KafkaContext) {
    // Your event processing logic...
  }
}
@@switch
@Controller()
@UseFilters(AppKafkaRetryFilter)
export class MyEventHandler {
  @Bind(Payload(), Ctx())
  @EventPattern('your-topic')
  async handleEvent(data, context) {
    // Your event processing logic...
  }
}
```

Pastikan untuk menyediakan Kafka producer di dalam module Anda:

```typescript
@@filename(app.module)
import { Kafka } from 'kafkajs';

@Module({
  providers: [
    AppKafkaRetryFilter,
    {
      provide: 'KAFKA_PRODUCER',
      useFactory: async () => {
        const kafka = new Kafka({ brokers: ['localhost:9092'] });
        const producer = kafka.producer();
        await producer.connect();
        return producer;
      },
    },
  ],
})
export class AppModule {}
```

#### Commit offset

Melakukan commit offset sangat penting saat bekerja dengan Kafka. Secara bawaan, pesan di-commit secara otomatis setelah waktu tertentu (lihat [dokumentasi autocommit KafkaJS](https://kafka.js.org/docs/consuming#autocommit)). `KafkaContext` memberi Anda akses ke consumer yang aktif untuk melakukan commit offset secara manual. Consumer tersebut adalah consumer KafkaJS dan bekerja seperti [implementasi asli KafkaJS](https://kafka.js.org/docs/consuming#manual-committing).

```typescript
@@filename()
@EventPattern('user.created')
async handleUserCreated(@Payload() data: IncomingMessage, @Ctx() context: KafkaContext) {
  // business logic

  const { offset } = context.getMessage();
  const partition = context.getPartition();
  const topic = context.getTopic();
  const consumer = context.getConsumer();
  // Commit the next offset to consume (i.e., current offset + 1)
  await consumer.commitOffsets([
    { topic, partition, offset: (Number(offset) + 1).toString() },
  ]);
}
@@switch
@Bind(Payload(), Ctx())
@EventPattern('user.created')
async handleUserCreated(data, context) {
  // business logic

  const { offset } = context.getMessage();
  const partition = context.getPartition();
  const topic = context.getTopic();
  const consumer = context.getConsumer();
  // Commit the next offset to consume (i.e., current offset + 1)
  await consumer.commitOffsets([
    { topic, partition, offset: (Number(offset) + 1).toString() },
  ]);
}
```

Untuk menonaktifkan auto-commit, atur `autoCommit: false` pada konfigurasi `run`, sebagai berikut:

```typescript
@@filename(main)
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
  transport: Transport.KAFKA,
  options: {
    client: {
      brokers: ['localhost:9092'],
    },
    run: {
      autoCommit: false
    }
  }
});
@@switch
const app = await NestFactory.createMicroservice(AppModule, {
  transport: Transport.KAFKA,
  options: {
    client: {
      brokers: ['localhost:9092'],
    },
    run: {
      autoCommit: false
    }
  }
});
```

#### Pembaruan status instance

Untuk mendapatkan pembaruan real-time mengenai koneksi dan status dari instance driver di baliknya, berlanggananlah ke stream `status`. Stream ini menyediakan pembaruan status khusus untuk driver yang dipilih. Untuk driver Kafka, stream `status` memancarkan event `connected`, `disconnected`, `rebalancing`, `crashed`, dan `stopped`.

```typescript
this.client.status.subscribe((status: KafkaStatus) => {
  console.log(status);
});
```

> info **Petunjuk** Tipe `KafkaStatus` diimpor dari package `@nestjs/microservices`.

Demikian pula, Anda dapat berlangganan ke stream `status` milik server untuk menerima notifikasi mengenai status server:

```typescript
const server = app.connectMicroservice<MicroserviceOptions>(...);
server.status.subscribe((status: KafkaStatus) => {
  console.log(status);
});
```

#### Producer dan consumer di balik layar

Untuk kasus penggunaan yang lebih lanjut, Anda mungkin perlu mengakses instance producer dan consumer di baliknya, misalnya untuk menutup koneksi secara manual atau menggunakan method khusus driver. Namun, dalam sebagian besar kasus, Anda **seharusnya tidak perlu** mengakses driver secara langsung.

Untuk melakukannya, gunakan property `producer` dan `consumer` yang diekspos oleh instance `ClientKafkaProxy`.

```typescript
const producer = this.client.producer;
const consumer = this.client.consumer;
```

#### Observabilitas

Pesan yang gagal di tiga layanan downstream sulit dilacak dari log. Dengan [NestJS Observe](https://www.observe.nestjs.com/?ref=docs-kafka 'NestJS Observe'), platform observabilitas resmi kami, yang terpasang di setiap layanan, handler `@MessagePattern()` dan `@EventPattern()` diinstrumentasi secara otomatis, dan mulai `@nestjs/microservices` 12.3.3 trace id ikut dibawa pada setiap record sebagai header setiap kali `ClientKafka` milik producer didaftarkan sebagai provider (misalnya dengan `ClientsModule`). Request milik producer dan handler milik consumer masuk dalam satu tampilan waterfall, lengkap dengan query dan panggilan yang dibuat oleh masing-masing pihak, tanpa kode tracing di keduanya. Lihat [Distributed tracing](/observability/distributed-tracing#tcp-redis-nats-dan-transport-microservice-lainnya).

<figure><img src="https://www.observe.nestjs.com/docs/telemetry/service-flow.webp" alt="Trace correlation across services" /></figure>
