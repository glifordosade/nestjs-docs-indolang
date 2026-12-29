### Konfigurasi

Aplikasi sering dijalankan di **environment** yang berbeda, dan setiap environment membutuhkan pengaturan konfigurasinya sendiri. Misalnya, environment lokal biasanya bergantung pada kredensial database yang hanya valid untuk instance database lokal, sedangkan environment produksi menggunakan kumpulan kredensial yang terpisah. Karena variabel konfigurasi berubah antar environment, praktik terbaiknya adalah [menyimpan variabel konfigurasi](https://12factor.net/config) di dalam environment.

Variabel environment yang didefinisikan secara eksternal dapat dilihat di dalam Node.js melalui global `process.env`. Anda dapat menangani banyak environment dengan mengatur variabel environment secara terpisah di masing-masing environment. Cara ini cepat menjadi merepotkan, terutama pada environment development dan testing, di mana nilai-nilai ini perlu mudah di-mock atau diubah.

Pada aplikasi Node.js, umumnya setiap environment direpresentasikan dengan berkas `.env` yang berisi pasangan key-value. Menjalankan aplikasi di environment yang berbeda tinggal menukar berkas `.env` yang sesuai.

Cara yang baik untuk menerapkan teknik ini di Nest adalah dengan membuat `ConfigModule` yang mengekspos `ConfigService`, yang memuat berkas `.env` yang sesuai. Anda dapat menulis module seperti itu sendiri, tetapi demi kemudahan, Nest menyediakan package `@nestjs/config`. Bab ini membahas package tersebut.

#### Instalasi

Untuk memulai, instal dependensi yang diperlukan:

```bash
$ npm i --save @nestjs/config
```

> info **Petunjuk** Package `@nestjs/config` secara internal menggunakan [dotenv](https://github.com/motdotla/dotenv).

> warning **Catatan** `@nestjs/config` membutuhkan TypeScript 4.1 atau yang lebih baru.

#### Memulai

Setelah instalasi selesai, impor `ConfigModule`. Biasanya, Anda mengimpornya ke `AppModule` root dan mengendalikan perilakunya dengan method statis `.forRoot()`. Pada langkah ini, pasangan key/value variabel environment di-parse dan di-resolve. Nanti, Anda akan melihat beberapa opsi untuk mengakses class `ConfigService` dari `ConfigModule` di module fitur lainnya.

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [ConfigModule.forRoot()],
})
export class AppModule {}
```

Kode ini memuat dan mem-parse berkas `.env` dari lokasi default (direktori tempat proses dimulai, biasanya root proyek), menggabungkan pasangan key/value dari berkas `.env` dengan variabel environment yang ditetapkan ke `process.env`, dan menyimpan hasilnya dalam struktur privat yang dapat Anda akses melalui `ConfigService`. Method `forRoot()` mendaftarkan provider `ConfigService`, yang menyediakan method `get()` untuk membaca variabel konfigurasi hasil parse dan penggabungan tersebut. Karena `@nestjs/config` bergantung pada [dotenv](https://github.com/motdotla/dotenv), package ini menggunakan aturan dotenv untuk menyelesaikan konflik nama variabel environment. Ketika sebuah key ada di runtime environment (misalnya, diatur melalui shell export seperti `export DATABASE_USER=test`) sekaligus di berkas `.env`, variabel environment runtime lebih diutamakan. Agar nilai dari berkas `.env` yang menang, atur opsi `override` ke `true`.

Contoh berkas `.env` terlihat seperti ini:

```json
DATABASE_USER=test
DATABASE_PASSWORD=test
```

Jika Anda membutuhkan beberapa variabel environment tersedia sebelum `ConfigModule` dimuat dan aplikasi Nest di-bootstrap (misalnya, untuk meneruskan konfigurasi microservice ke method `NestFactory#createMicroservice()`), gunakan opsi `--env-file` pada Nest CLI. Opsi ini menentukan path berkas `.env` yang dimuat sebelum aplikasi dimulai. CLI meneruskan berkas tersebut ke flag `--env-file` Node.js; lihat [dokumentasi Node.js](https://nodejs.org/dist/v20.18.1/docs/api/cli.html#--env-fileconfig) untuk detailnya.

```bash
$ nest start --env-file .env
```

#### Path berkas env kustom

Secara default, package ini mencari berkas `.env` di direktori kerja saat ini (biasanya direktori root aplikasi). Untuk menentukan path lain bagi berkas `.env`, atur property `envFilePath` pada objek opsi opsional yang Anda teruskan ke `forRoot()`, sebagai berikut:

```typescript
ConfigModule.forRoot({
  envFilePath: '.development.env',
});
```

Anda juga dapat menentukan beberapa path untuk berkas `.env`:

```typescript
ConfigModule.forRoot({
  envFilePath: ['.env.development.local', '.env.development'],
});
```

Jika sebuah variabel ditemukan di beberapa berkas, berkas yang pertama lebih diutamakan.

#### Menonaktifkan pemuatan variabel env

Jika Anda tidak ingin memuat berkas `.env` dan hanya ingin mengakses variabel environment dari runtime environment (misalnya, diatur melalui shell export seperti `export DATABASE_USER=test`), atur property `ignoreEnvFile` pada objek opsi ke `true`:

```typescript
ConfigModule.forRoot({
  ignoreEnvFile: true,
});
```

#### Dukungan `.env` native

Node.js dapat memuat berkas `.env` sendiri, dengan flag `--env-file` (opsi `nest start --env-file` yang ditunjukkan di atas memanfaatkannya) atau dengan method `process.loadEnvFile()`. Agar Node.js yang memuat berkas dan `ConfigModule` tetap digunakan untuk hal lainnya, atur `ignoreEnvFile` ke `true` seperti ditunjukkan di atas, sehingga module hanya membaca `process.env`:

```bash
$ node --env-file=.env dist/main.js
```

Karena variabel sudah ada di `process.env` saat `forRoot()` berjalan, validasi, `ConfigService#get()`, dan factory `registerAs()` bekerja seperti biasa. Namun, `ConfigModule` memperlakukan variabel-variabel ini sebagai predefined, sehingga variabel tersebut hanya divalidasi selama `validatePredefined` mempertahankan nilai defaultnya, yaitu `true`. Variabel yang sudah diatur di runtime environment selalu menang atas berkas (tidak ada padanan opsi `override`), dan dengan beberapa flag `--env-file`, berkas terakhir yang diutamakan, kebalikan dari `envFilePath`.

`process.loadEnvFile()` harus dijalankan sebelum `AppModule` diimpor, karena `forRoot()` membaca `process.env` saat berkas `app.module` dievaluasi. Pemanggilan di badan `main.ts` terlalu terlambat, jadi letakkan di berkas terpisah dan impor berkas tersebut lebih dulu:

```typescript
@@filename(main)
import './load-env.js'; // contains only process.loadEnvFile()
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
```

Alternatifnya, biarkan `ConfigModule` yang bertugas memuat berkas (`envFilePath`, `override`, dan seterusnya) dan ganti hanya parser-nya melalui opsi `parser`. Parser menerima isi setiap berkas sebagai `Buffer` dan mengembalikan pasangan key/value (defaultnya adalah `dotenv.parse`). Karena `util.parseEnv()` hanya menerima string, konversikan buffer terlebih dahulu:

```typescript
import { parseEnv } from 'node:util';

ConfigModule.forRoot({
  parser: (buf) => parseEnv(buf.toString()),
});
```

> warning **Peringatan** Parser Node.js di balik API ini tidak sepenuhnya kompatibel dengan dotenv. Misalnya, BOM UTF-8 masuk ke nama key pertama, tanda kutip di dalam nilai yang dikutip mengakhiri nilai tersebut (`'it's here'` menjadi `it`), dan nilai yang hanya terdiri dari spasi menelan baris berikutnya, sehingga variabel yang didefinisikan di sana hilang. Perilakunya juga telah berubah di antara rilis minor Node.js 20.x dan 22.x. Node.js tidak melakukan ekspansi variabel, dan `parseEnv()` mengembalikan key yang diurutkan berdasarkan nama, jadi jangan menggabungkan opsi `parser` dengan [`expandVariables`](/application/configuration#variabel-yang-dapat-diperluas): referensi ke variabel yang namanya berurutan lebih akhir akan di-resolve seolah-olah variabel tersebut tidak diatur.

#### Menggunakan module secara global

Untuk menggunakan `ConfigModule` di module lain, Anda perlu mengimpornya (seperti module Nest lainnya). Alternatifnya, deklarasikan sebagai [global module](/modules#global-module) dengan mengatur property `isGlobal` pada objek opsi ke `true`, seperti ditunjukkan di bawah. Dalam kasus itu, setelah `ConfigModule` dimuat di module root (misalnya, `AppModule`), Anda tidak perlu mengimpornya di module lain.

```typescript
ConfigModule.forRoot({
  isGlobal: true,
});
```

#### Berkas konfigurasi kustom

Untuk proyek yang lebih kompleks, Anda dapat menggunakan berkas konfigurasi kustom yang mengembalikan objek konfigurasi bersarang. Ini memungkinkan Anda mengelompokkan pengaturan konfigurasi yang berkaitan berdasarkan fungsi (misalnya, pengaturan terkait database) dan menyimpannya di berkas terpisah, sehingga dapat dikelola secara independen.

Berkas konfigurasi kustom mengekspor fungsi factory yang mengembalikan objek konfigurasi. Objek konfigurasi dapat berupa objek JavaScript biasa dengan tingkat sarang apa pun. Di dalam factory, objek `process.env` berisi pasangan key/value variabel environment yang telah di-resolve sepenuhnya (dengan berkas `.env` dan variabel yang didefinisikan secara eksternal di-resolve dan digabungkan seperti dijelaskan di [Memulai](/application/configuration#memulai)). Karena Anda mengendalikan objek konfigurasi yang dikembalikan, Anda dapat menambahkan logika apa pun yang diperlukan untuk mengonversi nilai ke tipe yang sesuai, mengatur nilai default, dan sebagainya. Contohnya:

```typescript
@@filename(config/configuration)
export default () => ({
  port: parseInt(process.env.PORT ?? '', 10) || 3000,
  database: {
    host: process.env.DATABASE_HOST,
    port: parseInt(process.env.DATABASE_PORT ?? '', 10) || 5432
  }
});
```

Muat berkas ini dengan property `load` pada objek opsi yang Anda teruskan ke method `ConfigModule.forRoot()`:

```typescript
import configuration from './config/configuration.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [configuration],
    }),
  ],
})
export class AppModule {}
```

> info **Petunjuk** Nilai yang ditetapkan ke property `load` adalah array, sehingga Anda dapat memuat beberapa berkas konfigurasi (misalnya, `load: [databaseConfig, authConfig]`).

Berkas konfigurasi kustom juga memungkinkan Anda memuat konfigurasi dari format lain, seperti YAML. Berikut contoh konfigurasi dalam format YAML:

```yaml
http:
  host: 'localhost'
  port: 8080

db:
  postgres:
    url: 'localhost'
    port: 5432
    database: 'yaml-db'

  sqlite:
    database: 'sqlite.db'
```

Untuk membaca dan mem-parse berkas YAML, Anda dapat menggunakan package `js-yaml`:

```bash
$ npm i js-yaml
```

Setelah package terinstal, gunakan fungsi `load()` miliknya untuk membaca berkas YAML yang dibuat di atas:

```typescript
@@filename(config/configuration)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

const YAML_CONFIG_FILENAME = 'config.yaml';

export default () => {
  return load(
    readFileSync(join(import.meta.dirname, YAML_CONFIG_FILENAME), 'utf8'),
  ) as Record<string, any>;
};
```

> warning **Catatan** Nest CLI tidak secara otomatis menyalin "asset" Anda (berkas non-TS) ke folder `dist` selama proses build. Untuk memastikan berkas YAML Anda tersalin, tentukan di objek `compilerOptions#assets` pada berkas `nest-cli.json`. Sebagai contoh, jika folder `config` berada di level yang sama dengan folder `src`, tambahkan `compilerOptions#assets` dengan nilai `"assets": [{{ '{' }}"include": "../config/*.yaml", "outDir": "./dist/config"{{ '}' }}]`. Lihat [Assets](/cli/monorepo#assets) untuk detailnya.

Berkas konfigurasi tidak divalidasi secara otomatis, bahkan jika Anda menggunakan opsi `validationSchema` pada `ConfigModule` (opsi itu hanya berlaku untuk variabel environment). Jika Anda membutuhkan validasi atau ingin menerapkan transformasi, tangani di fungsi factory, di mana Anda memiliki kendali penuh atas objek konfigurasi.

Misalnya, untuk memastikan port berada dalam rentang tertentu, tambahkan langkah validasi ke fungsi factory:

```typescript
@@filename(config/configuration)
export default () => {
  const config = load(
    readFileSync(join(import.meta.dirname, YAML_CONFIG_FILENAME), 'utf8'),
  ) as Record<string, any>;

  if (config.http.port < 1024 || config.http.port > 49151) {
    throw new Error('HTTP port must be between 1024 and 49151');
  }

  return config;
};
```

Sekarang, jika port berada di luar rentang yang ditentukan, aplikasi akan melempar error saat startup.

<app-banner-observe></app-banner-observe>

#### Menggunakan `ConfigService`

Untuk mengakses nilai konfigurasi, inject `ConfigService` terlebih dahulu. Seperti provider lainnya, Anda perlu mengimpor module yang memuatnya, yaitu `ConfigModule`, ke dalam module yang menggunakannya (kecuali Anda mengatur property `isGlobal` pada objek opsi yang diteruskan ke `ConfigModule.forRoot()` menjadi `true`). Impor ke dalam feature module seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(feature.module)
@Module({
  imports: [ConfigModule],
  // ...
})
```

Kemudian inject melalui constructor:

```typescript
constructor(private configService: ConfigService) {}
```

> info **Petunjuk** Impor `ConfigService` dari package `@nestjs/config`.

Kemudian gunakan di class Anda:

```typescript
// get an environment variable
const dbUser = this.configService.get<string>('DATABASE_USER');

// get a custom configuration value
const dbHost = this.configService.get<string>('database.host');
```

Seperti yang ditunjukkan di atas, gunakan method `configService.get()` untuk mendapatkan variabel lingkungan sederhana dengan meneruskan nama variabelnya. Anda dapat meneruskan type argument sebagai type hint TypeScript (misalnya, `get<string>(...)`). Method `get()` juga dapat menelusuri objek konfigurasi kustom bersarang (dibuat dengan [berkas konfigurasi kustom](/application/configuration#berkas-konfigurasi-kustom)), seperti pada contoh kedua.

Anda juga dapat mengambil seluruh objek konfigurasi kustom bersarang dengan menggunakan interface sebagai type hint:

```typescript
interface DatabaseConfig {
  host: string;
  port: number;
}

const dbConfig = this.configService.get<DatabaseConfig>('database');

// you can now use `dbConfig.port` and `dbConfig.host`
const port = dbConfig.port;
```

Method `get()` juga menerima argumen kedua yang opsional untuk menentukan nilai default, yang dikembalikan ketika key tidak ada:

```typescript
// use "localhost" when "database.host" is not defined
const dbHost = this.configService.get<string>('database.host', 'localhost');
```

Jika sebuah nilai wajib ada, gunakan method `getOrThrow()` sebagai gantinya. Method ini menerima argumen yang sama dengan `get()`, tetapi melempar error jika nilai yang diselesaikan adalah `undefined`, dan tipe kembaliannya tidak mencakup `undefined`:

```typescript
// throws if "DATABASE_USER" is not defined
const dbUser = this.configService.getOrThrow<string>('DATABASE_USER');
```

`ConfigService` memiliki dua generic opsional (type argument). Yang pertama membantu mencegah pengaksesan property konfigurasi yang tidak ada:

```typescript
interface EnvironmentVariables {
  PORT: number;
  TIMEOUT: string;
}

// somewhere in the code
constructor(private configService: ConfigService<EnvironmentVariables>) {
  const port = this.configService.get('PORT', { infer: true });

  // TypeScript Error: this is invalid as the URL property is not defined in EnvironmentVariables
  const url = this.configService.get('URL', { infer: true });
}
```

Dengan property `infer` diatur ke `true`, method `ConfigService#get` menyimpulkan tipe property dari interface. Misalnya, `port` bertipe `number`, karena `PORT` bertipe `number` dalam interface `EnvironmentVariables` (dengan opsi compiler `strictNullChecks` diaktifkan, tipenya menjadi `number | undefined`).

Dengan fitur `infer`, Anda juga dapat menyimpulkan tipe property dari objek konfigurasi kustom bersarang, bahkan saat menggunakan notasi titik:

```typescript
constructor(private configService: ConfigService<{ database: { host: string } }>) {
  const dbHost = this.configService.get('database.host', { infer: true })!;
  // typeof dbHost === "string"                                          |
  //                                                                     +--> non-null assertion operator
}
```

Generic kedua bergantung pada yang pertama. Generic ini bertindak sebagai type assertion yang menghilangkan tipe `undefined` yang dapat dikembalikan oleh method `ConfigService` ketika `strictNullChecks` diaktifkan. Contohnya:

```typescript
// ...
constructor(private configService: ConfigService<{ PORT: number }, true>) {
  //                                                               ^^^^
  const port = this.configService.get('PORT', { infer: true });
  //    ^^^ The type of port is 'number', so you don't need TS type assertions
}
```

> info **Petunjuk** Agar method `ConfigService#get` mengabaikan variabel `process.env` dan hanya mengambil nilai dari berkas konfigurasi kustom (serta dari variabel lingkungan yang telah divalidasi, jika Anda menggunakan validasi), atur opsi `skipProcessEnv` menjadi `true` pada objek opsi yang diteruskan ke `ConfigModule.forRoot()`.

#### Namespace konfigurasi

`ConfigModule` memungkinkan Anda mendefinisikan dan memuat beberapa berkas konfigurasi kustom, seperti yang ditunjukkan pada [Berkas konfigurasi kustom](/application/configuration#berkas-konfigurasi-kustom) di atas. Anda dapat mengelola hierarki konfigurasi yang kompleks dengan objek konfigurasi bersarang, seperti yang ditunjukkan pada bagian tersebut. Atau, Anda dapat mengembalikan objek konfigurasi ber-"namespace" dengan fungsi `registerAs()`, sebagai berikut:

```typescript
@@filename(config/database.config)
export default registerAs('database', () => ({
  host: process.env.DATABASE_HOST,
  port: process.env.DATABASE_PORT || 5432
}));
```

Seperti pada berkas konfigurasi kustom, di dalam factory function `registerAs()` Anda, objek `process.env` berisi pasangan key/value variabel lingkungan yang sudah sepenuhnya diselesaikan (dengan berkas `.env` dan variabel yang didefinisikan secara eksternal diselesaikan dan digabungkan seperti dijelaskan pada [Memulai](/application/configuration#memulai)).

> info **Petunjuk** Fungsi `registerAs()` diekspor dari package `@nestjs/config`.

Muat konfigurasi ber-namespace dengan property `load` pada objek opsi method `forRoot()`, dengan cara yang sama seperti memuat berkas konfigurasi kustom:

```typescript
import databaseConfig from './config/database.config.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      load: [databaseConfig],
    }),
  ],
})
export class AppModule {}
```

Untuk mendapatkan nilai `host` dari namespace `database`, gunakan notasi titik. Gunakan `'database'` sebagai prefiks nama property. Prefiks ini sesuai dengan nama namespace (diteruskan sebagai argumen pertama ke fungsi `registerAs()`):

```typescript
const dbHost = this.configService.get<string>('database.host');
```

Atau, Anda dapat meng-inject namespace `database` secara langsung, sehingga Anda mendapatkan strong typing:

```typescript
constructor(
  @Inject(databaseConfig.KEY)
  private dbConfig: ConfigType<typeof databaseConfig>,
) {}
```

> info **Petunjuk** Tipe `ConfigType` diekspor dari package `@nestjs/config`.

#### Konfigurasi ber-namespace di dalam module

Untuk menggunakan konfigurasi ber-namespace sebagai objek konfigurasi module lain dalam aplikasi Anda, gunakan method `.asProvider()` dari objek konfigurasi. Method ini mengubah konfigurasi ber-namespace Anda menjadi definisi provider yang dapat Anda teruskan ke method `forRootAsync()` (atau yang setara) pada module yang ingin Anda konfigurasi:

```typescript
import databaseConfig from './config/database.config.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync(databaseConfig.asProvider()),
  ],
})
```

Untuk memahami cara kerja method `.asProvider()`, lihat nilai kembaliannya:

```typescript
// Return value of the .asProvider() method
{
  imports: [ConfigModule.forFeature(databaseConfig)],
  useFactory: (configuration: ConfigType<typeof databaseConfig>) => configuration,
  inject: [databaseConfig.KEY]
}
```

Struktur ini memungkinkan Anda memasang konfigurasi ber-namespace ke module lain tanpa menulis boilerplate yang berulang, sehingga aplikasi Anda tetap terorganisir dan modular.

#### Cache variabel lingkungan

Mengakses `process.env` bisa lambat. Untuk meningkatkan performa method `ConfigService#get` pada variabel yang tersimpan di `process.env`, atur property `cache` pada objek opsi yang diteruskan ke `ConfigModule.forRoot()`:

```typescript
ConfigModule.forRoot({
  cache: true,
});
```

#### Registrasi parsial

Sejauh ini, kita memproses berkas konfigurasi di root module (misalnya, `AppModule`) dengan method `forRoot()`. Pada struktur proyek yang lebih kompleks, Anda mungkin memiliki berkas konfigurasi spesifik fitur yang berada di beberapa direktori berbeda. Alih-alih memuat semua berkas ini di root module, Anda dapat menggunakan fitur dari package `@nestjs/config` yang disebut **registrasi parsial**, yang hanya merujuk berkas konfigurasi yang terkait dengan setiap feature module. Gunakan static method `forFeature()` di dalam feature module untuk melakukan registrasi parsial, sebagai berikut:

```typescript
import databaseConfig from './config/database.config.js';

@Module({
  imports: [ConfigModule.forFeature(databaseConfig)],
})
export class DatabaseModule {}
```

> warning **Peringatan** Dalam beberapa keadaan, Anda mungkin perlu mengakses property yang dimuat melalui registrasi parsial di hook `onModuleInit()` alih-alih di constructor. Hal ini karena method `forFeature()` berjalan selama inisialisasi module, dan urutan inisialisasi module tidak dapat ditentukan. Jika Anda mengakses nilai yang dimuat dengan cara ini oleh module lain di constructor, module yang menjadi dependensi konfigurasi tersebut mungkin belum terinisialisasi. Method `onModuleInit()` hanya berjalan setelah semua module yang menjadi dependensinya telah diinisialisasi, sehingga teknik ini aman.

#### Validasi schema

Melempar exception saat aplikasi dimulai adalah praktik standar jika variabel lingkungan yang diperlukan tidak disediakan atau tidak memenuhi aturan validasi tertentu. Package `@nestjs/config` mendukung dua cara untuk melakukannya:

- Schema yang kompatibel dengan [Standard Schema](https://standardschema.dev/) yang diteruskan melalui opsi `validationSchema`. Library apa pun yang mengimplementasikan spesifikasi ini dapat digunakan, seperti [Zod](https://zod.dev/), [Valibot](https://valibot.dev/), dan [ArkType](https://arktype.io/).
- Fungsi `validate()` kustom yang menerima variabel lingkungan sebagai input.

Instal library validasi pilihan Anda. Contoh ini menggunakan Zod:

```bash
$ npm install --save zod
```

Sekarang definisikan schema validasi dan teruskan melalui property `validationSchema` pada objek opsi yang diteruskan ke `forRoot()`, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(app.module)
import { z } from 'zod';

@Module({
  imports: [
    ConfigModule.forRoot({
      validationSchema: z.object({
        NODE_ENV: z
          .enum(['development', 'production', 'test', 'provision'])
          .default('development'),
        PORT: z.coerce.number().default(3000),
      }),
    }),
  ],
})
export class AppModule {}
```

Schema ini menetapkan nilai default untuk `NODE_ENV` dan `PORT`, yang digunakan jika Anda tidak menyediakan variabel tersebut di lingkungan (berkas `.env` atau lingkungan proses). Untuk mewajibkan sebuah variabel, biarkan tanpa nilai default. Langkah validasi kemudian akan melempar exception saat bootstrap jika variabel tersebut tidak ada.

Variabel lingkungan selalu berupa string, itulah sebabnya `PORT` menggunakan `z.coerce.number()`. `ConfigService` menyajikan nilai yang dikembalikan oleh schema, sehingga koersi dan transformasi yang dideklarasikan di schema berlaku pada konfigurasi yang dibaca aplikasi Anda. Variabel yang tidak dideklarasikan oleh schema tetap tersedia melalui `ConfigService` juga.

Secara default, variabel lingkungan yang tidak dikenal (banyak entri tidak terkait yang selalu ada di `process.env`, seperti `PATH` dan `HOME`) tidak memicu exception validasi, dan setiap variabel yang gagal dilaporkan, bukan hanya yang pertama. Setiap error validasi diformat sebagai `PATH: message`, dan error digabungkan dengan baris baru.

Anda dapat meneruskan opsi khusus library melalui key `validationOptions`. Karena opsi ini bertipe sesuai spesifikasi Standard Schema, pengaturan khusus library diletakkan di bawah `libraryOptions`:

```typescript
@@filename(app.module)
import { z } from 'zod';

@Module({
  imports: [
    ConfigModule.forRoot({
      validationSchema: z.object({
        NODE_ENV: z
          .enum(['development', 'production', 'test', 'provision'])
          .default('development'),
        PORT: z.coerce.number().default(3000),
      }),
      validationOptions: {
        libraryOptions: {
          // options specific to your validation library
        },
      },
    }),
  ],
})
export class AppModule {}
```

> info **Petunjuk** Joi masih didukung, tetapi memerlukan **Joi v18 atau yang lebih baru**, yang mengimplementasikan spesifikasi Standard Schema. Teruskan `Joi.object({{ '{' }} ... &#125;)` ke `validationSchema` seperti sebelumnya, dan letakkan pengaturan Joi seperti `allowUnknown` dan `abortEarly` di bawah `validationOptions.libraryOptions`. Untuk schema Joi, `@nestjs/config` mempertahankan default historisnya yaitu `allowUnknown: true` dan `abortEarly: false`, dan menggabungkan opsi yang Anda teruskan di atasnya. Untuk proyek baru, kami merekomendasikan library Standard Schema modern seperti Zod.

> info **Petunjuk** Untuk menonaktifkan validasi variabel lingkungan yang telah ditentukan sebelumnya, atur property `validatePredefined` menjadi `false` pada objek opsi yang diteruskan ke `forRoot()`. Variabel lingkungan yang telah ditentukan adalah variabel proses (variabel `process.env`) yang sudah diatur sebelum module diimpor. Misalnya, jika Anda menjalankan aplikasi dengan `PORT=3000 node main.js`, maka `PORT` adalah variabel lingkungan yang telah ditentukan.

#### Fungsi validate kustom

Sebagai alternatif, Anda dapat menentukan fungsi `validate` yang **sinkron**. Fungsi ini menerima objek berisi environment variable (dari berkas `.env` dan process) dan mengembalikan objek berisi environment variable yang sudah tervalidasi, sehingga Anda dapat mengonversi atau memodifikasinya jika diperlukan. Jika fungsi melempar error, aplikasi tidak akan bootstrap.

Contoh ini menggunakan package `class-transformer` dan `class-validator`. Pertama, definisikan:

- sebuah class dengan batasan validasi,
- sebuah fungsi validate yang memanfaatkan fungsi `plainToInstance` dan `validateSync`.

```typescript
@@filename(env.validation)
import { plainToInstance } from 'class-transformer';
import { IsEnum, IsNumber, Max, Min, validateSync } from 'class-validator';

enum Environment {
  Development = "development",
  Production = "production",
  Test = "test",
  Provision = "provision",
}

class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment;

  @IsNumber()
  @Min(0)
  @Max(65535)
  PORT: number;
}

export function validate(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    config,
    { enableImplicitConversion: true },
  );
  const errors = validateSync(validatedConfig, { skipMissingProperties: false });

  if (errors.length > 0) {
    throw new Error(errors.toString());
  }
  return validatedConfig;
}
```

Setelah itu, berikan fungsi `validate` sebagai opsi konfigurasi dari `ConfigModule`:

```typescript
@@filename(app.module)
import { validate } from './env.validation.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      validate,
    }),
  ],
})
export class AppModule {}
```

#### Fungsi getter kustom

`ConfigService` mendefinisikan method generik `get()` yang mengambil nilai konfigurasi berdasarkan key. Anda juga dapat menambahkan fungsi getter untuk gaya penulisan kode yang lebih natural:

```typescript
@@filename(api-config.service)
@Injectable()
export class ApiConfigService {
  constructor(private configService: ConfigService) {}

  get isAuthEnabled(): boolean {
    return this.configService.get('AUTH_ENABLED') === 'true';
  }
}
@@switch
@Dependencies(ConfigService)
@Injectable()
export class ApiConfigService {
  constructor(configService) {
    this.configService = configService;
  }

  get isAuthEnabled() {
    return this.configService.get('AUTH_ENABLED') === 'true';
  }
}
```

> info **Petunjuk** Contoh ini mengasumsikan bahwa `AUTH_ENABLED` adalah sebuah string. Jika schema validasi Anda mengonversinya menjadi boolean, `get()` mengembalikan nilai hasil konversi, sehingga kembalikan langsung `this.configService.get<boolean>('AUTH_ENABLED')` alih-alih membandingkannya dengan `'true'`.

Sekarang Anda dapat menggunakan fungsi getter sebagai berikut:

```typescript
@@filename(app.service)
@Injectable()
export class AppService {
  constructor(apiConfigService: ApiConfigService) {
    if (apiConfigService.isAuthEnabled) {
      // Authentication is enabled
    }
  }
}
@@switch
@Dependencies(ApiConfigService)
@Injectable()
export class AppService {
  constructor(apiConfigService) {
    if (apiConfigService.isAuthEnabled) {
      // Authentication is enabled
    }
  }
}
```

#### Hook environment variable dimuat

Jika konfigurasi sebuah module bergantung pada environment variable yang dimuat dari berkas `.env`, gunakan hook `ConfigModule.envVariablesLoaded` untuk memastikan bahwa berkas tersebut sudah dimuat sebelum Anda membaca objek `process.env`:

```typescript
export async function getStorageModule() {
  await ConfigModule.envVariablesLoaded;
  return process.env.STORAGE === 'S3' ? S3StorageModule : DefaultStorageModule;
}
```

Konstruksi ini menjamin bahwa semua variabel konfigurasi sudah dimuat begitu promise `ConfigModule.envVariablesLoaded` ter-resolve.

#### Konfigurasi module kondisional

Terkadang Anda mungkin ingin memuat sebuah module secara kondisional dan menentukan kondisinya pada sebuah environment variable. Package `@nestjs/config` menyediakan `ConditionalModule` untuk keperluan ini.

```typescript
@Module({
  imports: [
    ConfigModule.forRoot(),
    ConditionalModule.registerWhen(FooModule, 'USE_FOO'),
  ],
})
export class AppModule {}
```

Module ini memuat `FooModule` kecuali environment variable `USE_FOO` diatur ke `false` (tidak peka huruf besar/kecil). Jika variabel tersebut tidak didefinisikan, `FooModule` dimuat. Anda juga dapat memberikan kondisi kustom: sebuah fungsi yang menerima referensi `process.env` dan mengembalikan boolean:

```typescript
@Module({
  imports: [
    ConfigModule.forRoot(),
    ConditionalModule.registerWhen(
      FooBarModule,
      (env: NodeJS.ProcessEnv) => !!env['foo'] && !!env['bar'],
    ),
  ],
})
export class AppModule {}
```

Saat menggunakan `ConditionalModule`, pastikan `ConfigModule` juga dimuat di aplikasi, agar hook `ConfigModule.envVariablesLoaded` ter-resolve. Jika hook tidak ter-resolve dalam 5 detik (atau dalam batas waktu, dalam milidetik, yang diatur melalui property `timeout` pada argumen `options` ketiga dari method `registerWhen()`), `ConditionalModule` melempar error dan Nest membatalkan proses menjalankan aplikasi.

#### Variabel yang dapat diperluas

Package `@nestjs/config` mendukung ekspansi environment variable. Dengan teknik ini, Anda dapat membuat environment variable bersarang, di mana satu variabel dirujuk di dalam definisi variabel lainnya. Contohnya:

```json
APP_URL=mywebsite.com
SUPPORT_EMAIL=support@${APP_URL}
```

Dengan konstruksi ini, variabel `SUPPORT_EMAIL` ter-resolve menjadi `'support@mywebsite.com'`. Sintaks `${{ '{' }}...{{ '}' }}` memicu resolusi nilai variabel `APP_URL` di dalam definisi `SUPPORT_EMAIL`.

> info **Petunjuk** Untuk fitur ini, package `@nestjs/config` secara internal menggunakan [dotenv-expand](https://github.com/motdotla/dotenv-expand).

Aktifkan ekspansi environment variable dengan property `expandVariables` pada objek opsi yang diberikan ke `ConfigModule.forRoot()`, seperti ditunjukkan di bawah. Alih-alih `true`, Anda juga dapat memberikan objek berisi opsi untuk `dotenv-expand`.

```typescript
@@filename(app.module)
@Module({
  imports: [
    ConfigModule.forRoot({
      // ...
      expandVariables: true,
    }),
  ],
})
export class AppModule {}
```

#### Menggunakan di `main.ts`

Meskipun konfigurasi disimpan di dalam sebuah service, Anda tetap dapat menggunakannya di berkas `main.ts`, misalnya untuk membaca variabel seperti port aplikasi atau host CORS.

Untuk mengaksesnya, gunakan method `app.get()` dengan class service:

```typescript
const configService = app.get(ConfigService);
```

Selanjutnya Anda dapat menggunakannya seperti biasa, dengan memanggil method `get()` menggunakan key konfigurasi:

```typescript
const port = configService.get('PORT');
```
