### Logger

Nest dilengkapi dengan logger bawaan yang digunakan selama bootstrap aplikasi dan dalam beberapa situasi lain, seperti menampilkan exception yang tertangkap (yaitu, system logging). Fungsionalitas ini disediakan oleh class `Logger` di package `@nestjs/common`. Anda dapat mengontrol sepenuhnya perilaku sistem logging, termasuk hal-hal berikut:

- menonaktifkan logging sepenuhnya
- menentukan tingkat detail (misalnya, menampilkan error, warning, informasi debug, dll.)
- mengonfigurasi format pesan log (raw, JSON, berwarna, dll.)
- mengganti timestamp pada logger default (misalnya, menggunakan standar ISO 8601 sebagai format tanggal)
- mengganti logger default sepenuhnya
- menyesuaikan logger default dengan melakukan extend
- menggunakan dependency injection untuk menyederhanakan penyusunan dan pengujian aplikasi Anda

Anda juga dapat menggunakan logger bawaan, atau membuat implementasi kustom Anda sendiri, untuk mencatat event dan pesan tingkat aplikasi Anda sendiri.

Logger bawaan bukan hanya kemudahan untuk development. Dikombinasikan dengan [JSON output](#json-logging), [structured logging params](#structured-logging-params), dan trace id yang dilampirkan [NestJS Observe](#correlating-logs-with-requests) pada setiap baris yang ditulis selama sebuah request, logger ini mencakup apa yang dibutuhkan sebagian besar aplikasi production dari sebuah logger: satu record yang dapat dibaca mesin per baris di stdout, field yang dapat di-query, log level, dan cara untuk mengaitkan setiap baris dengan request yang menulisnya. Platform container dan log aggregator (CloudWatch, Cloud Logging, Datadog, Loki, Elasticsearch, dan sebagainya) menerima output tersebut apa adanya, tanpa dependensi tambahan di aplikasi Anda. Bagian [Logging in production](#logging-in-production) di bawah menunjukkan setup lengkapnya.

Gunakan library khusus seperti [Pino](https://github.com/pinojs/pino) atau [Winston](https://github.com/winstonjs/winston) ketika Anda membutuhkan sesuatu yang sengaja tidak disediakan logger bawaan: menulis ke file atau transport lain dari dalam proses, serializer kustom, atau throughput maksimal pada service yang sangat banyak menulis log. Lihat [Use external logger](#use-external-logger).

#### Basic customization

Untuk menonaktifkan logging, atur property `logger` menjadi `false` pada objek opsi aplikasi Nest (opsional), yang diteruskan sebagai argumen kedua ke method `NestFactory.create()`.

```typescript
const app = await NestFactory.create(AppModule, {
  logger: false,
});
await app.listen(process.env.PORT ?? 3000);
```

Untuk mengaktifkan log level tertentu, atur property `logger` menjadi array string yang menentukan log level yang akan ditampilkan, sebagai berikut:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: ['error', 'warn'],
});
await app.listen(process.env.PORT ?? 3000);
```

Nilai dalam array dapat berupa kombinasi apa pun dari `'log'`, `'fatal'`, `'error'`, `'warn'`, `'debug'`, dan `'verbose'`.

> info **Petunjuk** Log level bersifat kaskade dari level paling parah dalam array: setiap level yang setidaknya sama parahnya juga diaktifkan. Oleh karena itu `['log']` juga mengaktifkan `'warn'`, `'error'`, dan `'fatal'`. Level yang kurang parah hanya diaktifkan jika dicantumkan, sehingga `['debug', 'error']` mengaktifkan `'debug'`, `'error'`, dan `'fatal'`, tetapi tidak `'log'` atau `'warn'`.

Untuk mengaktifkan suatu level beserta semua level yang lebih parah darinya, bangun array dengan `filterLogLevels()` alih-alih mencantumkan level secara manual. Fungsi ini menerima sebuah string, sehingga cocok untuk environment variable:

```typescript
import { filterLogLevels } from '@nestjs/common';

const app = await NestFactory.create(AppModule, {
  logger: filterLogLevels(process.env.LOG_LEVEL ?? '>=warn'), // ['warn', 'error', 'fatal']
});
```

Selain `'>=warn'`, fungsi ini menerima `'>warn'` (hanya yang lebih parah dari `warn`), daftar yang dipisahkan koma seperti `'log,error'`, atau satu level. String kosong atau yang tidak dikenali akan mengembalikan semua level, dan level yang tidak dikenal setelah `>` atau `>=` akan melempar error.

Anda tidak perlu menghubungkannya sendiri untuk membaca level dari environment: ketika tidak ada level yang diteruskan, `ConsoleLogger` bawaan membaca environment variable `NEST_LOG_LEVEL`, dengan format yang sama:

```bash
NEST_LOG_LEVEL='>=warn' node dist/main.js
```

Variabel ini dibaca pertama kali saat logger memeriksa suatu level, bukan saat `@nestjs/common` di-import, sehingga nilai yang dimuat belakangan dari file `.env` tetap terbaca. Level yang diteruskan melalui kode (lewat opsi `logger`, opsi `logLevels`, atau `app.useLogger()`) lebih diutamakan daripadanya. Nilai yang tidak valid akan mencatat warning dan mengaktifkan semua level.

Untuk mengubah level setelah aplikasi dibuat (misalnya, setelah konfigurasi Anda dimuat), teruskan array level ke `app.useLogger()`. Nest meneruskannya ke method `setLogLevels()` milik logger saat ini:

```typescript
app.useLogger(['error', 'warn']);
```

Untuk menonaktifkan output berwarna, teruskan instance `ConsoleLogger` dengan property `colors` diatur ke `false` sebagai nilai property `logger`:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: new ConsoleLogger({
    colors: false,
  }),
});
```

Warna juga nonaktif secara default ketika environment variable `NO_COLOR` diatur ke nilai apa pun yang tidak kosong.

Untuk mengonfigurasi prefix pada setiap pesan log, teruskan instance `ConsoleLogger` dengan property `prefix` yang diatur:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: new ConsoleLogger({
    prefix: 'MyApp', // Default is "Nest"
  }),
});
```

Tabel berikut mencantumkan semua opsi yang tersedia:

| Opsi              | Deskripsi                                                                                                                                                                                                                                                                                                                                            | Default                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `logLevels`       | Log level yang diaktifkan. Jika tidak diatur, dibaca dari environment variable `NEST_LOG_LEVEL`.                                                                                                                                                                                                                                                                                                                      | `['log', 'fatal', 'error', 'warn', 'debug', 'verbose']` |
| `timestamp`       | Jika diaktifkan, akan mencetak timestamp (selisih waktu) antara pesan log saat ini dan sebelumnya. Catatan: Opsi ini tidak digunakan ketika `json` diaktifkan.                                                                                                                                                                                        | `false`                                        |
| `prefix`          | Prefix yang digunakan untuk setiap pesan log. Catatan: Opsi ini tidak digunakan ketika `json` diaktifkan.                                                                                                                                                                                                                                            | `Nest`                                         |
| `json`            | Jika diaktifkan, akan mencetak pesan log dalam format JSON.                                                                                                                                                                                                                                                                                          | `false`                                        |
| `colors`          | Jika diaktifkan, akan mencetak pesan log berwarna.                                                                                                                                                                                                                                                                                                   | `true` (`false` jika `json` diaktifkan atau `NO_COLOR` diatur) |
| `context`         | Context dari logger.                                                                                                                                                                                                                                                                                                                                 | `undefined`                                    |
| `forceConsole`    | Jika diaktifkan, akan menggunakan `console.log`/`console.error` alih-alih `process.stdout.write`/`process.stderr.write`. Berguna di lingkungan test, seperti Jest, yang melakukan buffering pada pemanggilan console.                                                                                                                                  | `false`                                        |
| `compact`         | Jika diaktifkan, akan mencetak pesan log dalam satu baris, bahkan jika berupa objek dengan banyak property. Jika diatur ke angka, n elemen terdalam digabungkan dalam satu baris selama semua property muat dalam breakLength. Elemen array yang pendek juga dikelompokkan bersama.                                                                  | `false` (`true` jika `json` diaktifkan)        |
| `maxArrayLength`  | Menentukan jumlah maksimum elemen Array, TypedArray, Map, Set, WeakMap, dan WeakSet yang disertakan saat memformat. Atur ke null atau Infinity untuk menampilkan semua elemen. Atur ke 0 atau negatif untuk tidak menampilkan elemen. Diabaikan ketika `json` diaktifkan, warna dinonaktifkan, dan `compact` diatur ke true karena menghasilkan output JSON yang dapat di-parse. | `100`                                          |
| `maxStringLength` | Menentukan jumlah maksimum karakter yang disertakan saat memformat. Atur ke null atau Infinity untuk menampilkan semua elemen. Atur ke 0 atau negatif untuk tidak menampilkan karakter. Diabaikan ketika `json` diaktifkan, warna dinonaktifkan, dan `compact` diatur ke true karena menghasilkan output JSON yang dapat di-parse.                      | `10000`                                        |
| `sorted`          | Jika diaktifkan, akan mengurutkan key saat memformat objek. Dapat juga berupa fungsi pengurutan kustom. Diabaikan ketika `json` diaktifkan, warna dinonaktifkan, dan `compact` diatur ke true karena menghasilkan output JSON yang dapat di-parse.                                                                                                     | `false`                                        |
| `depth`           | Menentukan berapa kali rekursi dilakukan saat memformat objek. Berguna untuk memeriksa objek besar. Untuk rekursi hingga ukuran maksimum call stack, teruskan Infinity atau null. Diabaikan ketika `json` diaktifkan, warna dinonaktifkan, dan `compact` diatur ke true karena menghasilkan output JSON yang dapat di-parse.                            | `5`                                            |
| `showHidden`      | Jika true, symbol dan property objek yang non-enumerable disertakan dalam hasil format. Entri WeakMap dan WeakSet juga disertakan, begitu pula property prototype yang didefinisikan pengguna                                                                                                                                                         | `false`                                        |
| `redact`          | Property yang disamarkan pada nilai yang dicatat, berupa nama key (`'password'`) atau path bertitik (`'user.password'`). Lihat [Redacting sensitive values](#redacting-sensitive-values). | `undefined` |
| `breakLength`     | Panjang di mana nilai input dipecah menjadi beberapa baris. Atur ke Infinity untuk memformat input dalam satu baris (dikombinasikan dengan "compact" diatur ke true). Diabaikan ketika `json` diaktifkan, warna dinonaktifkan, dan `compact` diatur ke true karena menghasilkan output JSON yang dapat di-parse.                                      | `Infinity` ketika `compact` diaktifkan, atau ketika warna nonaktif dan `compact` tidak secara eksplisit `false`; selain itu `80` |

#### JSON logging

JSON logging sangat penting untuk observability aplikasi dan untuk integrasi dengan sistem manajemen log. Untuk mengaktifkannya, buat instance `ConsoleLogger` dengan property `json` diatur ke `true`, lalu teruskan sebagai nilai property `logger` saat membuat instance aplikasi:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: new ConsoleLogger({
    json: true,
  }),
});
```

Konfigurasi ini menghasilkan log dalam format JSON terstruktur, sehingga lebih mudah diintegrasikan dengan sistem eksternal seperti log aggregator dan platform cloud. Misalnya, platform seperti **AWS ECS** (Elastic Container Service) mendukung log JSON secara native, sehingga memungkinkan fitur seperti:

- **Log filtering**: mempersempit log berdasarkan field seperti level log, timestamp, atau metadata kustom.
- **Search and analysis**: menggunakan tool query untuk menganalisis dan melacak tren perilaku aplikasi Anda.

Jika Anda menggunakan [NestJS Mau](https://mau.nestjs.com), JSON logging juga memungkinkan Anda melihat log dalam format terstruktur yang tertata rapi, yang sangat berguna untuk debugging dan pemantauan performa.

> info **Catatan** Ketika `json` diatur ke `true`, `ConsoleLogger` menetapkan `colors` ke `false` dan `compact` ke `true` secara default. Dengan kedua nilai tersebut, setiap entri diserialisasi dengan `JSON.stringify()`, sehingga output berupa JSON yang valid dan bebas dari artefak pemformatan. Untuk development, Anda dapat secara eksplisit mengatur `colors` ke `true` (atau `compact` ke `false`). Entri kemudian dirender dengan `util.inspect()` milik Node, yang lebih mudah dibaca saat debugging lokal tetapi tidak lagi berupa JSON yang ketat.

Saat JSON logging diaktifkan, output log terlihat seperti ini (dalam satu baris):

```json
{
  "level": "log",
  "pid": 19096,
  "timestamp": 1607370779834,
  "message": "Starting Nest application...",
  "context": "NestFactory"
}
```

Setiap entri memiliki field berikut:

- `level`: level log.
- `pid`: id proses.
- `timestamp`: waktu entri ditulis, dalam milidetik sejak Unix epoch. Opsi `timestamp` dan `prefix`, serta [format timestamp kustom](#memperluas-logger-bawaan), hanya berlaku untuk output teks.
- `message`: pesan, sebagaimana diteruskan ke logger.
- `context`: context logger, jika ada.
- `stack`: stack trace yang diteruskan ke `error()`, jika ada.
- `params`: [params structured logging](#structured-logging-params), jika ada yang diteruskan.

Seperti pada mode teks, entri `error` ditulis ke stderr dan semua level lainnya ke stdout.

#### Structured logging params

Pesan log sering perlu membawa metadata: id user, durasi request, correlation id. Mulai NestJS v12, objek biasa (plain object) yang diteruskan **setelah** argumen pesan pertama diperlakukan sebagai structured params dan dilampirkan ke entri log yang sama, alih-alih dikeluarkan sebagai record log terpisah.

```typescript
const logger = new Logger('UserService');
logger.log('User created', { userId: 1, email: 'foo@bar.com' });
```

Dalam mode teks, params ditambahkan secara inline ke baris terformat yang sama:

```plaintext
[Nest] 3785  - 02/26/2026, 10:04:41 AM     LOG [UserService] User created { userId: 1, email: 'foo@bar.com' }
```

Saat beberapa plain object diteruskan, objek-objek tersebut digabungkan menjadi satu set params:

```typescript
logger.log('Request handled', { method: 'GET' }, { path: '/api', duration: 42 });
```

```plaintext
[Nest] 3785  - 02/26/2026, 10:04:41 AM     LOG [UserService] Request handled { method: 'GET', path: '/api', duration: 42 }
```

Dalam mode JSON, params secara default disarangkan di bawah key `params`:

```json
{
  "level": "log",
  "pid": 3785,
  "timestamp": 1772089691769,
  "message": "User created",
  "context": "UserService",
  "params": { "userId": 1, "email": "foo@bar.com" }
}
```

Untuk menyebarkannya ke root objek JSON (yang lebih disukai oleh beberapa log aggregator), aktifkan `flattenParams`:

```typescript
new ConsoleLogger({ json: true, flattenParams: true });
```

```json
{
  "level": "log",
  "pid": 3785,
  "timestamp": 1772089691769,
  "message": "User created",
  "context": "UserService",
  "userId": 1,
  "email": "foo@bar.com"
}
```

Opsi `ConsoleLogger` yang relevan adalah:

| Option             | Description                                                                                                   | Default |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | ------- |
| `structuredParams` | Jika diaktifkan, plain object yang dilog setelah pesan dilampirkan ke entri yang sama sebagai params.         | `true`  |
| `flattenParams`    | Jika diaktifkan, params disebarkan ke root record JSON alih-alih disarangkan di bawah `params`. Param yang key-nya sudah digunakan record (seperti `message` atau `level`) akan dibuang. Hanya mode JSON; memerlukan `structuredParams`. | `false` |

> info **Petunjuk** Hanya **plain object** yang diperlakukan sebagai params. Array, string, angka, instance class, dan `null` tetap dilog sebagai pesan terpisah (string yang diteruskan sebagai argumen *terakhir* tetap diperlakukan sebagai context), dan plain object yang diteruskan sebagai argumen *pertama* tetap diperlakukan sebagai pesan itu sendiri. Atur `structuredParams: false` untuk mengembalikan perilaku sebelum v12.

#### Redacting sensitive values

Header, body request, dan error dari HTTP client yang diteruskan ke logger sering membawa data rahasia. Agar tidak muncul di output, daftarkan property yang akan disamarkan pada opsi `redact`:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: new ConsoleLogger({
    json: true,
    redact: ['password', 'authorization', 'user.token'],
  }),
});
```

```typescript
logger.log('User signed in', {
  userId: 1,
  password: 'secret',
  headers: { authorization: 'Bearer abc' },
});
// {"level":"log",...,"message":"User signed in","params":{"userId":1,"password":"[REDACTED]","headers":{"authorization":"[REDACTED]"}}}
```

Nama tanpa titik (`password`) cocok dengan property bernama itu pada kedalaman berapa pun. Path bertitik (`user.token`) cocok ketika key-key terakhir yang mengarah ke sebuah property adalah key tersebut, juga pada kedalaman berapa pun. Indeks array dilewati, sehingga `users.token` juga cocok dengan `{{ '{' }} users: [{{ '{' }} token {{ '}' }}] {{ '}' }}`. Key dibandingkan tanpa membedakan huruf besar/kecil. Untuk menggunakan pengganti selain `"[REDACTED]"`, teruskan sebuah objek: `redact: {{ '{' }} paths: ['password'], censor: '***' {{ '}' }}`.

Redaksi berlaku untuk structured params dan untuk pesan yang bukan string (objek, array, dan error, termasuk `cause`-nya), baik dalam mode teks maupun JSON. Pesan string, pesan error, dan stack trace dicetak apa adanya, jadi jangan menyisipkan data rahasia ke dalamnya. Nilai yang Anda log tidak pernah dimutasi: hanya objek di jalur menuju property yang disamarkan yang disalin.

#### Logging in production

Jika digabungkan, output JSON dan structured params memberi Anda log kelas production hanya dari logger bawaan:

```typescript
// main.ts
const app = await NestFactory.create(AppModule, {
  logger: new ConsoleLogger({
    json: true,
    logLevels: ['log', 'warn', 'error', 'fatal'],
  }),
});
```

```typescript
// orders.service.ts
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  async capture(order: Order) {
    // ...
    this.logger.log('Payment captured', { orderId: order.id, amount: order.total });
  }
}
```

Dengan [NestJS Observe](#correlating-logs-with-requests) terpasang, setiap baris yang ditulis selama sebuah request juga membawa trace id request tersebut, tanpa mengubah satu pun pemanggilan log:

```json
{"level":"log","pid":66803,"timestamp":1789978166281,"message":"Payment captured","context":"OrdersService","params":{"orderId":"ord_8f2a","amount":4200},"traceId":"0199a3f2-7c1e-7b40-9d2a-5e8f1c3b7a64"}
```

Satu baris itu dapat difilter berdasarkan level dan context, dapat di-query berdasarkan `orderId`, dan dapat dihubungkan dengan setiap baris lain dari request yang sama, yang merupakan tugas yang biasanya membuat banyak tim memasang logger pihak ketiga. Tulis log ke stdout seperti ini dan biarkan platform (Docker, Kubernetes, ECS, Cloud Run, dan sebagainya) yang mengumpulkan dan mengirimkannya. Dengan begitu rotasi, buffering, dan pengiriman berada di luar proses aplikasi Anda.

> info **Petunjuk** Atur `flattenParams: true` jika aggregator Anda hanya mengindeks field tingkat atas, sehingga `orderId` menjadi field tingkat root alih-alih `params.orderId`.

#### Using the logger for application logging

Anda dapat menggabungkan beberapa teknik di atas untuk menyediakan perilaku dan format yang konsisten, baik untuk logging sistem Nest maupun logging event/pesan aplikasi Anda sendiri.

Praktik yang baik adalah membuat instance class `Logger` dari `@nestjs/common` di setiap service Anda, dengan menyertakan nama service sebagai argumen `context` pada constructor `Logger`:

```typescript
import { Logger, Injectable } from '@nestjs/common';

@Injectable()
class MyService {
  private readonly logger = new Logger(MyService.name);

  doSomething() {
    this.logger.log('Doing something...');
  }
}
```

Pada implementasi logger default, `context` dicetak dalam tanda kurung siku, seperti `NestFactory` pada contoh di bawah ini:

```bash
[Nest] 19096  - 12/08/2019, 7:12:59 AM     LOG [NestFactory] Starting Nest application...
```

Jika sebuah pesan mahal untuk dibuat, teruskan fungsi yang mengembalikannya. Pada format teks default, `ConsoleLogger` bawaan memanggil fungsi tersebut hanya ketika level diaktifkan, sehingga baris `debug` yang dinonaktifkan tidak membebani apa pun:

```typescript
this.logger.debug(() => `Cache state: ${JSON.stringify(this.cache.dump())}`);
```

Jika Anda menyediakan logger kustom melalui `app.useLogger()`, Nest menggunakannya secara internal, dan pemanggilan yang dilakukan melalui instance `Logger` didelegasikan ke logger tersebut. Kode Anda tetap tidak bergantung pada implementasi, dan Anda dapat mengganti logger default dengan milik Anda sendiri dengan memanggil `app.useLogger()`.

Misalnya, jika Anda mengikuti langkah-langkah pada bagian <a href="application/logger#dependency-injection">Dependency injection</a> di bawah dan memanggil `app.useLogger(app.get(MyLogger))`, pemanggilan `this.logger.log()` berikutnya dari `MyService` akan menghasilkan pemanggilan method `log()` pada instance `MyLogger`.

Ini sesuai untuk sebagian besar kasus. Jika Anda memerlukan kustomisasi lebih lanjut (seperti menambah dan memanggil method kustom), lihat bagian <a href="application/logger#injecting-a-custom-logger">Injecting a custom logger</a>.

#### Log dengan timestamp

Untuk mencetak selisih timestamp pada setiap pesan log, berikan pengaturan opsional `timestamp: true` saat membuat instance logger:

```typescript
import { Logger, Injectable } from '@nestjs/common';

@Injectable()
class MyService {
  private readonly logger = new Logger(MyService.name, { timestamp: true });

  doSomething() {
    this.logger.log('Doing something with timestamp here ->');
  }
}
```

Ini akan menghasilkan output dengan format berikut:

```bash
[Nest] 19096  - 04/19/2024, 7:12:59 AM     LOG [MyService] Doing something with timestamp here -> +5ms
```

Perhatikan `+5ms` di akhir baris. Nilai tersebut adalah waktu yang berlalu sejak baris sebelumnya yang ditulis oleh `ConsoleLogger` mana pun dalam proses, bukan hanya oleh logger ini.

#### Implementasi kustom

Anda dapat menyediakan implementasi logger kustom agar digunakan Nest untuk system logging dengan mengatur property `logger` ke sebuah objek yang memenuhi interface `LoggerService`. Misalnya, Anda dapat menginstruksikan Nest untuk menggunakan objek JavaScript `console` global (yang mengimplementasikan interface `LoggerService`), sebagai berikut:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: console,
});
await app.listen(process.env.PORT ?? 3000);
```

Untuk mengimplementasikan logger kustom Anda sendiri, implementasikan setiap method dari interface `LoggerService`, seperti yang ditunjukkan di bawah ini:

```typescript
import { LoggerService, LogLevel, Injectable } from '@nestjs/common';

@Injectable()
export class MyLogger implements LoggerService {
  /**
   * Write a 'log' level log.
   */
  log(message: any, ...optionalParams: any[]) {}

  /**
   * Write a 'fatal' level log.
   */
  fatal(message: any, ...optionalParams: any[]) {}

  /**
   * Write an 'error' level log.
   */
  error(message: any, ...optionalParams: any[]) {}

  /**
   * Write a 'warn' level log.
   */
  warn(message: any, ...optionalParams: any[]) {}

  /**
   * Write a 'debug' level log.
   */
  debug?(message: any, ...optionalParams: any[]) {}

  /**
   * Write a 'verbose' level log.
   */
  verbose?(message: any, ...optionalParams: any[]) {}

  /**
   * Set the enabled log levels. Called by `app.useLogger()`
   * when it's given an array of levels.
   */
  setLogLevels?(levels: LogLevel[]) {}
}
```

Nest meneruskan argumen dari sebuah pemanggilan langsung ke logger Anda, sehingga pada `error()` sebuah stack trace dan sebuah context dapat tiba pada posisi yang sama. Instance `Logger` yang dibuat dengan context akan menambahkannya sebagai argumen terakhir dan, ketika `error()` dipanggil hanya dengan pesan, terlebih dahulu menempatkan `undefined` pada posisi stack:

| Pemanggilan                                          | `optionalParams` yang diterima oleh `error()` |
| ---------------------------------------------------- | -------------------------------------- |
| `Logger.error('Failed', err.stack)`                  | `[err.stack]`                          |
| `Logger.error('Failed', 'MyService')`                | `['MyService']`                        |
| `new Logger('MyService').error('Failed')`            | `[undefined, 'MyService']`             |
| `new Logger('MyService').error('Failed', err.stack)` | `[err.stack, 'MyService']`             |
| `new Logger('MyService').error(err)`                 | `[undefined, 'MyService']`             |

Dengan satu argumen, nilainya bisa salah satunya. `ConsoleLogger` bawaan menganggap sebuah string sebagai stack trace jika string tersebut berisi stack frame (baris berindentasi seperti `at bootstrap (main.ts:8:9)` setelah baris pertama), dan sebagai context jika tidak. Dengan dua argumen, keduanya adalah stack trace (atau `undefined`) dan context, dalam urutan tersebut. Ketika pesannya berupa error, seperti pada baris terakhir, stack trace-nya ada pada error itu sendiri (`message.stack`). Exception filter Nest mencatat unhandled exception dengan cara ini, dengan context `'ExceptionsHandler'`.

Selanjutnya Anda dapat menyediakan instance `MyLogger` melalui property `logger` pada objek opsi aplikasi Nest:

```typescript
const app = await NestFactory.create(AppModule, {
  logger: new MyLogger(),
});
await app.listen(process.env.PORT ?? 3000);
```

Teknik ini, meskipun sederhana, tidak menggunakan dependency injection untuk class `MyLogger`. Hal ini dapat menimbulkan tantangan, terutama untuk pengujian, dan membatasi reusabilitas `MyLogger`. Untuk solusi yang lebih baik, lihat bagian <a href="application/logger#dependency-injection">Dependency injection</a> di bawah.

#### Memperluas logger bawaan

Alih-alih menulis logger dari awal, Anda mungkin dapat memenuhi kebutuhan dengan memperluas class `ConsoleLogger` bawaan dan meng-override perilaku tertentu dari implementasi default:

```typescript
import { ConsoleLogger } from '@nestjs/common';

export class MyLogger extends ConsoleLogger {
  error(message: any, ...optionalParams: any[]) {
    // add your tailored logic here
    super.error(message, ...optionalParams);
  }
}
```

Stack trace dan context sampai ke `optionalParams` seperti yang tercantum pada bagian <a href="application/logger#custom-implementation">Implementasi kustom</a>.

Pendekatan yang sama dapat mengubah format timestamp. Misalnya, untuk mencetak timestamp ISO 8601 alih-alih tanggal berformat locale, override method protected `getTimestamp()`:

```typescript
import { ConsoleLogger } from '@nestjs/common';

export class IsoTimestampLogger extends ConsoleLogger {
  protected getTimestamp() {
    return new Date().toISOString();
  }
}
```

```bash
[Nest] 19096  - 2026-09-28T06:46:17.869Z     LOG [NestFactory] Starting Nest application...
```

Ini hanya berlaku untuk output teks. Dengan [JSON logging](#json-logging), field `timestamp` selalu berupa milidetik sejak Unix epoch.

Anda dapat menggunakan logger yang diperluas tersebut di feature module Anda seperti dijelaskan pada bagian <a href="application/logger#using-the-logger-for-application-logging">Menggunakan logger untuk application logging</a> di atas.

Anda dapat menginstruksikan Nest untuk menggunakan logger yang diperluas untuk system logging dengan memberikan instance-nya melalui property `logger` pada objek opsi aplikasi (seperti ditunjukkan pada bagian <a href="application/logger#custom-implementation">Implementasi kustom</a> di atas), atau dengan teknik yang ditunjukkan pada bagian <a href="application/logger#dependency-injection">Dependency injection</a> di bawah. Jika Anda melakukannya, panggil `super`, seperti pada contoh kode di atas, untuk mendelegasikan pemanggilan method log ke class induk (bawaan) agar Nest dapat mengandalkan fitur bawaan yang diharapkannya.

<app-banner-courses></app-banner-courses>

#### Dependency injection

Untuk fungsionalitas logging yang lebih lanjut, manfaatkan dependency injection. Misalnya, Anda mungkin ingin meng-inject `ConfigService` ke dalam logger untuk mengustomisasinya, lalu meng-inject logger kustom Anda ke controller dan/atau provider lain. Untuk mengaktifkan dependency injection pada logger kustom Anda, buat class yang mengimplementasikan `LoggerService` dan daftarkan class tersebut sebagai provider dalam sebuah module. Misalnya, Anda dapat:

1. Mendefinisikan class `MyLogger` yang memperluas `ConsoleLogger` bawaan atau meng-override-nya sepenuhnya, seperti ditunjukkan pada bagian sebelumnya. Pastikan untuk mengimplementasikan interface `LoggerService`.
2. Membuat `LoggerModule` seperti ditunjukkan di bawah, dan menyediakan `MyLogger` dari module tersebut.

```typescript
import { Module } from '@nestjs/common';
import { MyLogger } from './my-logger.service.js';

@Module({
  providers: [MyLogger],
  exports: [MyLogger],
})
export class LoggerModule {}
```

Dengan konstruksi ini, logger kustom Anda tersedia untuk module lain mana pun. Karena class `MyLogger` merupakan bagian dari sebuah module, ia dapat menggunakan dependency injection (misalnya, untuk meng-inject `ConfigService`). Satu langkah lagi diperlukan agar Nest menggunakan logger kustom ini untuk system logging (misalnya, untuk bootstrapping dan penanganan error).

Karena instansiasi aplikasi (`NestFactory.create()`) terjadi di luar konteks module mana pun, ia tidak berpartisipasi dalam fase dependency injection normal pada inisialisasi. Jadi Anda harus memastikan bahwa setidaknya satu module aplikasi mengimpor `LoggerModule`, yang memicu Nest untuk membuat instance singleton dari class `MyLogger`.

Selanjutnya Anda dapat menginstruksikan Nest untuk menggunakan instance singleton `MyLogger` yang sama dengan konstruksi berikut:

```typescript
const app = await NestFactory.create(AppModule, {
  bufferLogs: true,
});
app.useLogger(app.get(MyLogger));
await app.listen(process.env.PORT ?? 3000);
```

> info **Catatan** Pada contoh di atas, `bufferLogs` diatur ke `true` agar semua log ditahan dalam buffer sampai logger kustom (`MyLogger` dalam kasus ini) terpasang. Dengan `autoFlushLogs` aktif (default), Nest mem-flush buffer secara otomatis: aplikasi HTTP (atau microservice) mem-flush-nya saat mulai listen pada `app.listen()`, dan [application context](/standalone-applications) mandiri mem-flush-nya saat Anda memanggil `app.useLogger()`. Jika inisialisasi gagal, Nest langsung mem-flush-nya. Ketika Nest tidak dapat membuat provider (misalnya, karena factory-nya melempar error), Nest kembali menggunakan `ConsoleLogger` asli untuk mencetak buffer dan error tersebut. Ketika lifecycle hook seperti `onModuleInit()` ditolak (reject), Nest mencetak buffer melalui logger yang Anda pasang (atau melalui logger asli, jika belum ada yang dipasang) tetapi tidak mencatat error-nya: pemanggilan yang memulai inisialisasi, seperti `app.listen()`, akan ditolak dengan error tersebut. Atur `autoFlushLogs` ke `false` untuk mem-flush buffer sendiri dengan `app.flushLogs()` (atau `Logger.flush()` yang static).

Di sini, method `get()` pada instance `NestApplication` mengambil instance singleton dari `MyLogger`. Teknik ini pada dasarnya adalah cara untuk "meng-inject" instance logger agar digunakan oleh Nest. Pemanggilan `app.get()` bergantung pada instance tersebut yang terlebih dahulu dibuat melalui import module, seperti dijelaskan di atas.

Anda juga dapat meng-inject provider `MyLogger` ini ke dalam class fitur Anda, sehingga memastikan perilaku logging yang konsisten pada system logging Nest maupun application logging. Lihat <a href="application/logger#using-the-logger-for-application-logging">Menggunakan logger untuk application logging</a> dan <a href="application/logger#injecting-a-custom-logger">Meng-inject logger kustom</a> di bawah untuk informasi lebih lanjut.

> warning **Peringatan** Jika sebuah provider factory atau lifecycle hook memanggil `process.exit()` sendiri (misalnya, setelah pemeriksaan koneksi gagal), atau sebuah langkah startup tidak pernah selesai (seperti koneksi yang terus mencoba ulang), tidak ada isi buffer yang dicetak, bahkan ketika Anda menghentikan proses dengan `Ctrl+C`. Lemparkan error sebagai gantinya, sehingga inisialisasi gagal dan Nest mem-flush buffer.

Ketika log startup harus selalu terlihat, bahkan jika proses keluar atau macet, jangan buffer log tersebut: berikan instance logger sebagai opsi `logger` pada `NestFactory.create()`, seperti ditunjukkan pada [Implementasi kustom](#implementasi-kustom), sehingga Nest menyerahkan setiap baris kepadanya segera setelah dicatat. Instance tersebut dibuat di luar sistem dependency injection, sehingga tidak dapat meng-inject provider seperti `ConfigService`.

#### Injecting a custom logger

Untuk memulai, extend logger bawaan dengan kode seperti berikut. Opsi `scope`, yang diberikan sebagai metadata konfigurasi untuk subclass `ConsoleLogger`, menentukan scope [transient](/fundamentals/injection-scopes) sehingga setiap consumer mendapatkan instance logger-nya sendiri. Hal ini penting karena setiap module menetapkan context yang unik pada logger-nya melalui `setContext()` — dengan singleton, pemanggilan tersebut akan menimpa context di seluruh aplikasi. Pada contoh ini, kita tidak melakukan extend pada method `ConsoleLogger` satu per satu (seperti `log()`, `warn()`, dll.), meskipun Anda dapat melakukannya.

```typescript
import { Injectable, Scope, ConsoleLogger } from '@nestjs/common';

@Injectable({ scope: Scope.TRANSIENT })
export class MyLogger extends ConsoleLogger {
  customLog() {
    this.log('Please feed the cat!');
  }
}
```

Selanjutnya, buat sebuah `LoggerModule` dengan susunan seperti ini:

```typescript
import { Module } from '@nestjs/common';
import { MyLogger } from './my-logger.service.js';

@Module({
  providers: [MyLogger],
  exports: [MyLogger],
})
export class LoggerModule {}
```

Selanjutnya, import `LoggerModule` ke dalam feature module Anda. Karena `MyLogger` melakukan extend pada `ConsoleLogger`, Anda dapat menggunakan method `setContext()`-nya dan mulai menggunakan custom logger yang sadar context, seperti ini:

```typescript
import { Injectable } from '@nestjs/common';
import { MyLogger } from './my-logger.service.js';

@Injectable()
export class CatsService {
  private readonly cats: Cat[] = [];

  constructor(private myLogger: MyLogger) {
    // Due to transient scope, CatsService has its own unique instance of MyLogger,
    // so setting context here will not affect other instances in other services
    this.myLogger.setContext('CatsService');
  }

  findAll(): Cat[] {
    // You can call all the default methods
    this.myLogger.warn('About to return cats!');
    // And your custom methods
    this.myLogger.customLog();
    return this.cats;
  }
}
```

`MyLogger` juga mewarisi sisa API `ConsoleLogger`: `resetContext()` mengembalikan context yang diteruskan ke constructor, dan `isLevelEnabled('debug')` memberi tahu Anda apakah suatu level sedang aktif, sehingga Anda dapat melewati penyiapan data untuk baris log yang akan dibuang.

Terakhir, instruksikan Nest untuk menggunakan instance dari custom logger tersebut di file `main.ts` Anda, seperti ditunjukkan di bawah. Contoh ini tidak mengustomisasi perilaku logger (dengan meng-override method `ConsoleLogger` seperti `log()`, `warn()`, dll.), sehingga langkah ini tidak sepenuhnya diperlukan di sini. Langkah ini **diperlukan** jika Anda menambahkan logika kustom pada method tersebut dan ingin Nest menggunakan implementasi yang sama.

```typescript
const app = await NestFactory.create(AppModule, {
  bufferLogs: true,
});
app.useLogger(new MyLogger());
await app.listen(process.env.PORT ?? 3000);
```

> info **Petunjuk** Sebagai alternatif, alih-alih mengatur `bufferLogs` menjadi `true`, Anda dapat menonaktifkan logger sementara dengan opsi `logger: false`. Perlu diketahui bahwa jika Anda meneruskan `logger: false` ke `NestFactory.create()`, tidak ada yang dicatat sampai Anda memanggil `useLogger()`, sehingga Anda mungkin melewatkan error inisialisasi yang penting. Jika Anda tidak keberatan beberapa pesan awal dicatat dengan logger default, hilangkan opsi `logger: false`.

#### Correlating logs with requests

Memusatkan log menyelesaikan masalah penyimpanan, bukan investigasi. Setelah setiap instance mengirim log ke tempat yang sama, bagian tersulitnya menjadi merekonstruksi *satu* request dari ribuan baris yang saling bercampur. Itulah sebabnya begitu banyak debugging di production sebenarnya adalah pekerjaan membuat correlation id, meneruskannya ke setiap pemanggilan log, dan berharap tidak ada bagian di jalurnya yang lupa meneruskannya.

[NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') menghilangkan pekerjaan pencatatan tersebut. Aktifkan `forwardLogs` dan setiap baris yang ditulis melalui `Logger` Nest akan ditangkap dengan trace tempat baris itu ditulis yang sudah terlampir:

```typescript
ObserveModule.forRoot({
  serviceId: 'orders-api',
  forwardLogs: true,
});
```

Anda tetap memanggil `this.logger.log()` dengan param `orderId` persis seperti sebelumnya: tanpa correlation id yang perlu dibuat, tanpa objek context yang perlu diteruskan melalui lapisan service Anda. Pada halaman eksekusi, log untuk satu request tersebut kemudian ditempatkan pada jam milik trace itu sendiri, setiap baris berada di samping span yang sedang berjalan saat baris itu ditulis, sehingga "peringatan retry muncul *sebelum* timeout, bukan sesudahnya" adalah sesuatu yang dapat Anda lihat, bukan Anda simpulkan dari timestamp di tiga aliran log.

Param structured logging juga ikut terbawa, sehingga `orderId` tetap menjadi field yang dapat di-query alih-alih diratakan ke dalam teks pesan. Baris log juga dapat dijadikan alert tersendiri, misalnya: "beri tahu saya ketika `payment declined` muncul lebih dari 10 kali dalam 15 menit".

Jika Anda lebih memilih menyimpan isi log di aggregator Anda sendiri, Anda tidak perlu meneruskan apa pun. Bahkan dengan `forwardLogs` nonaktif, SDK memperluas `ConsoleLogger` sehingga setiap baris yang ditulis selama sebuah request membawa trace id request tersebut: di akhir baris pada format default (`   Trace ID: <id>`, setelah pesan), dan sebagai field `traceId` ketika [JSON logging](#json-logging) diaktifkan:

```json
{"level":"log","pid":66803,"timestamp":1789978166281,"message":"Payment captured","context":"OrdersService","traceId":"0199a3f2-7c1e-7b40-9d2a-5e8f1c3b7a64"}
```

Id tersebut cukup untuk berpindah dari sebuah baris di stack Anda yang sudah ada ke trace lengkap di dashboard. Fitur ini aktif secara default dan dikendalikan oleh opsi `attachTraceIdToLogs` (lihat [Trace correlation](/observability/sdk#korelasi-trace)). Baris yang ditulis di luar request (misalnya saat bootstrap) dibiarkan apa adanya. Perluasan ini hanya berlaku untuk `ConsoleLogger` bawaan Nest, jadi jika Anda menggantinya dengan [external logger](#use-external-logger), baca id tersebut sendiri dengan `TracerService.currentTraceId()`. Lihat [referensi SDK](/observability/sdk#log) untuk forwarding dan pengaturan redaction-nya.

Trace id bukan satu-satunya hal yang hidup selama sebuah request berlangsung. SDK menyimpan store `AsyncLocalStorage` untuk setiap request, job, dan message yang diinstrumentasinya, dan `TracerService` mengeksposnya melalui `setAttribute()` dan `getAttribute()`. Itu adalah tempat yang wajar untuk user atau tenant yang menjadi subjek sebuah request, yang dapat dibaca dari mana saja di hilir tanpa perlu meneruskannya melalui setiap pemanggilan. Lihat [Request-scoped attributes](/observability/manual-instrumentation#atribut-dengan-cakupan-request), dan recipe [Async local storage](/recipes/async-local-storage) untuk perbandingannya dengan store yang Anda siapkan sendiri.

#### Use external logger

Seperti yang ditunjukkan [Logging in production](#logging-in-production), logger bawaan sudah mencakup structured logging yang terpusat untuk sebagian besar aplikasi. Beberapa kebutuhan tetap memerlukan library khusus seperti [Pino](https://github.com/pinojs/pino) atau [Winston](https://github.com/winstonjs/winston): beberapa transport in-process (file, syslog, HTTP), serializer kustom, atau overhead serendah mungkin pada service yang mencatat log dengan volume sangat tinggi. Seperti pada aplikasi Node.js standar mana pun, Anda dapat memanfaatkan sepenuhnya module semacam itu di Nest: implementasikan interface `LoggerService` seperti dijelaskan di [Custom implementation](#implementasi-kustom), atau gunakan integrasi dari komunitas.
