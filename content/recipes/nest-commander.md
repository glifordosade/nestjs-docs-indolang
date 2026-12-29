### Nest Commander

Memperluas bab [aplikasi standalone](/standalone-applications), package [nest-commander](https://nest-commander.jaymcdoniel.dev) memungkinkan Anda menulis aplikasi command-line dengan struktur yang mirip dengan aplikasi Nest pada umumnya.

> info **Catatan** `nest-commander` adalah package pihak ketiga dan tidak dikelola oleh tim inti NestJS. Harap laporkan masalah apa pun terkait library ini di [repositori nest-commander](https://github.com/jmcdo29/nest-commander/issues/new/choose).

#### Instalasi

Pertama, instal package tersebut:

```bash
$ npm i nest-commander
```

#### Berkas Command

`nest-commander` memungkinkan Anda menulis aplikasi command-line menggunakan [decorator](https://www.typescriptlang.org/docs/handbook/decorators.html): decorator `@Command()` untuk class dan decorator `@Option()` untuk method dari class tersebut. Setiap class command harus memperluas (extend) abstract class `CommandRunner` dan diberi decorator `@Command()`.

Nest memperlakukan setiap command sebagai `@Injectable()`, sehingga dependency injection bekerja seperti biasa. Abstract class `CommandRunner` memastikan setiap command memiliki method `run()` yang mengembalikan `Promise<void>` dan menerima parameter `string[], Record<string, any>`. Method `run()` adalah tempat dimulainya logika command Anda. Argumen pertamanya adalah array yang berisi semua parameter yang tidak cocok dengan flag opsi mana pun, jika Anda perlu bekerja dengan beberapa parameter. Pada argumen kedua, objek opsi, nama property sesuai dengan property `name` yang diberikan pada decorator `@Option()`, dan nilainya adalah nilai kembalian dari handler opsi yang bersangkutan. Untuk keamanan tipe yang lebih baik, Anda juga dapat membuat interface untuk opsi Anda.

#### Menjalankan Command

Dalam aplikasi NestJS, Anda menggunakan `NestFactory` untuk membuat server dan menjalankannya dengan `listen()`. Demikian pula, package `nest-commander` mengekspos API untuk menjalankan aplikasi command-line Anda: impor `CommandFactory`, panggil method statis `run()`, dan teruskan root module aplikasi Anda:

```ts
import { CommandFactory } from 'nest-commander';
import { AppModule } from './app.module.js';

async function bootstrap() {
  await CommandFactory.run(AppModule);
}

await bootstrap();
```

Secara default, logger Nest dinonaktifkan saat menggunakan `CommandFactory`. Untuk mengaktifkannya, teruskan logger sebagai argumen kedua ke method `run()`. Anda dapat menyediakan logger NestJS kustom atau array berisi level log yang ingin Anda tampilkan. Misalnya, teruskan `['error']` untuk mencetak hanya log error Nest.

```ts
import { CommandFactory } from 'nest-commander';
import { AppModule } from './app.module.js';
import { LogService } from './log.service.js';

async function bootstrap() {
  await CommandFactory.run(AppModule, new LogService());

  // or, if you only want to print Nest's warnings and errors
  await CommandFactory.run(AppModule, ['warn', 'error']);
}

await bootstrap();
```

Di balik layar, `CommandFactory` memanggil `NestFactory` untuk Anda dan memanggil `app.close()` saat command selesai, sehingga Anda tidak perlu khawatir tentang kebocoran memori. Untuk menambahkan penanganan error, bungkus pemanggilan `run()` dalam blok `try/catch`, atau rangkai pemanggilan `.catch()` pada pemanggilan `bootstrap()`.

#### Pengujian

`nest-commander` menyediakan utilitas pengujian yang selaras dengan seluruh ekosistem NestJS. Alih-alih menggunakan `CommandFactory` untuk membuat command dalam mode pengujian, gunakan `CommandTestFactory` dari package `nest-commander-testing` dan teruskan metadata module Anda, mirip dengan cara kerja `Test.createTestingModule()` dari `@nestjs/testing`. Faktanya, utilitas ini menggunakan `@nestjs/testing` di balik layar. Anda tetap dapat merangkai pemanggilan `overrideProvider()` sebelum memanggil `compile()` untuk mengganti provider dalam pengujian.

#### Menggabungkan semuanya

Class berikut mendefinisikan command CLI yang dapat menerima subcommand `basic` atau dipanggil secara langsung. Class ini mendukung flag `-n`, `-s`, dan `-b` (beserta bentuk panjangnya), dengan parser kustom untuk setiap opsi. Flag `--help` juga didukung, sebagaimana lazimnya pada commander.

```ts
import { Command, CommandRunner, Option } from 'nest-commander';
import { LogService } from './log.service.js';

interface BasicCommandOptions {
  string?: string;
  boolean?: boolean;
  number?: number;
}

@Command({ name: 'basic', description: 'A parameter parse' })
export class BasicCommand extends CommandRunner {
  constructor(private readonly logService: LogService) {
    super();
  }

  async run(
    passedParam: string[],
    options?: BasicCommandOptions,
  ): Promise<void> {
    if (options?.boolean !== undefined && options?.boolean !== null) {
      this.runWithBoolean(passedParam, options.boolean);
    } else if (options?.number) {
      this.runWithNumber(passedParam, options.number);
    } else if (options?.string) {
      this.runWithString(passedParam, options.string);
    } else {
      this.runWithNone(passedParam);
    }
  }

  @Option({
    flags: '-n, --number [number]',
    description: 'A basic number parser',
  })
  parseNumber(val: string): number {
    return Number(val);
  }

  @Option({
    flags: '-s, --string [string]',
    description: 'A string return',
  })
  parseString(val: string): string {
    return val;
  }

  @Option({
    flags: '-b, --boolean [boolean]',
    description: 'A boolean parser',
  })
  parseBoolean(val: string): boolean {
    return JSON.parse(val);
  }

  runWithString(param: string[], option: string): void {
    this.logService.log({ param, string: option });
  }

  runWithNumber(param: string[], option: number): void {
    this.logService.log({ param, number: option });
  }

  runWithBoolean(param: string[], option: boolean): void {
    this.logService.log({ param, boolean: option });
  }

  runWithNone(param: string[]): void {
    this.logService.log({ param });
  }
}
```

Pastikan class command ditambahkan ke dalam sebuah module:

```ts
@Module({
  providers: [LogService, BasicCommand],
})
export class AppModule {}
```

Kemudian, untuk menjalankan CLI, tambahkan kode berikut ke berkas `main.ts` Anda:

```ts
async function bootstrap() {
  await CommandFactory.run(AppModule);
}

await bootstrap();
```

Anda kini memiliki aplikasi command-line.

#### Informasi Lebih Lanjut

Kunjungi [situs dokumentasi nest-commander](https://nest-commander.jaymcdoniel.dev) untuk informasi lebih lanjut, contoh, dan dokumentasi API.
