### SWC

[SWC](https://swc.rs/) (Speedy Web Compiler) adalah platform berbasis Rust yang dapat diperluas dan digunakan untuk kompilasi maupun bundling. Menggunakan SWC dengan Nest CLI adalah cara sederhana untuk mempercepat proses pengembangan Anda secara signifikan.

> info **Petunjuk** SWC sekitar **20 kali lebih cepat** dibandingkan compiler TypeScript bawaan.

#### Instalasi

Untuk memulai, instal beberapa package terlebih dahulu:

```bash
$ npm i --save-dev @swc/cli @swc/core
```

#### Memulai

Setelah instalasi selesai, Anda dapat menggunakan builder `swc` dengan Nest CLI, sebagai berikut:

```bash
$ nest start -b swc
# OR nest start --builder swc
```

> info **Petunjuk** Jika repository Anda berupa monorepo, lihat bagian [Monorepo](/recipes/swc#monorepo).

Alih-alih meneruskan flag `-b`, Anda dapat mengatur property `compilerOptions.builder` ke `"swc"` di berkas `nest-cli.json` Anda:

```json
{
  "compilerOptions": {
    "builder": "swc"
  }
}
```

Untuk menyesuaikan perilaku builder, teruskan objek yang berisi dua atribut, yaitu `type` (`"swc"`) dan `options`, sebagai berikut:

```json
{
  "compilerOptions": {
    "builder": {
      "type": "swc",
      "options": {
        "swcrcPath": "infrastructure/.swcrc",
      }
    }
  }
}
```

Sebagai contoh, agar SWC mengompilasi berkas `.jsx` dan `.tsx`, gunakan konfigurasi berikut:

```json
{
  "compilerOptions": {
    "builder": {
      "type": "swc",
      "options": { "extensions": [".ts", ".tsx", ".js", ".jsx"] }
    },
  }
}

```

Untuk menjalankan aplikasi dalam watch mode, gunakan perintah berikut:

```bash
$ nest start -b swc -w
# OR nest start --builder swc --watch
```

#### Pengecekan tipe

Tidak seperti compiler TypeScript bawaan, SWC tidak melakukan pengecekan tipe sendiri. Untuk mengaktifkan pengecekan tipe, gunakan flag `--type-check`:

```bash
$ nest start -b swc --type-check
```

Perintah ini menginstruksikan Nest CLI untuk menjalankan `tsc` dalam mode `noEmit` bersamaan dengan SWC, yang melakukan pengecekan tipe secara asynchronous. Alih-alih meneruskan flag `--type-check`, Anda juga dapat mengatur property `compilerOptions.typeCheck` ke `true` di berkas `nest-cli.json` Anda:

```json
{
  "compilerOptions": {
    "builder": "swc",
    "typeCheck": true
  }
}
```

#### Plugin CLI (SWC)

Flag `--type-check` secara otomatis mengeksekusi **plugin CLI NestJS** dan menghasilkan berkas metadata yang telah diserialisasi, yang kemudian dapat dimuat oleh aplikasi saat runtime.

#### Konfigurasi SWC

Builder SWC telah dikonfigurasi sebelumnya untuk menyesuaikan kebutuhan aplikasi NestJS. Namun, Anda dapat menyesuaikan konfigurasi dengan membuat berkas `.swcrc` di direktori root dan mengatur opsi sesuai kebutuhan:

```json
{
  "$schema": "https://swc.rs/schema.json",
  "sourceMaps": true,
  "jsc": {
    "parser": {
      "syntax": "typescript",
      "decorators": true,
      "dynamicImport": true
    },
    "baseUrl": "./"
  },
  "minify": false
}
```

> info **Petunjuk** Builder SWC menghasilkan format module yang sama dengan yang dihasilkan oleh compiler TypeScript: ES module saat berkas `package.json` Anda mengatur `"type": "module"` (bawaan untuk proyek baru), dan CommonJS jika tidak. Pengaturan `module` di `.swcrc` akan menimpa hal ini.

#### Monorepo

> info **Petunjuk** Sejak NestJS v12, monorepo menggunakan builder Rspack secara bawaan, yang sudah mengompilasi kode Anda dengan SWC (melalui `swc-loader` bawaan Rspack). Pengaturan berikut hanya berlaku jika Anda menggunakan builder webpack yang telah usang.

Jika repository Anda berupa monorepo, maka alih-alih menggunakan builder `swc`, Anda harus mengonfigurasi `webpack` untuk menggunakan `swc-loader`.

Pertama, instal package yang diperlukan:

```bash
$ npm i --save-dev swc-loader
```

Setelah instalasi selesai, buat berkas `webpack.config.js` di direktori root aplikasi Anda dengan konten berikut:

```js
const swcDefaultConfig = require('@nestjs/cli/lib/compiler/defaults/swc-defaults').swcDefaultsFactory().swcOptions;

module.exports = {
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: {
          loader: 'swc-loader',
          options: swcDefaultConfig,
        },
      },
    ],
  },
};
```

#### Monorepo dan plugin CLI

Jika Anda menggunakan plugin CLI, `swc-loader` tidak memuatnya secara otomatis. Sebaliknya, Anda harus membuat berkas terpisah yang memuatnya secara manual. Untuk melakukannya, buat berkas `generate-metadata.ts` di sebelah berkas `main.ts` dengan konten berikut:

```ts
import { PluginMetadataGenerator } from '@nestjs/cli/lib/compiler/plugins/plugin-metadata-generator.js';
import { ReadonlyVisitor } from '@nestjs/swagger/plugin';

const generator = new PluginMetadataGenerator();
generator.generate({
  visitors: [new ReadonlyVisitor({ introspectComments: true, pathToSource: import.meta.dirname })],
  outputDir: import.meta.dirname,
  watch: true,
  tsconfigPath: 'apps/<name>/tsconfig.app.json',
});
```

> info **Petunjuk** Contoh ini menggunakan plugin `@nestjs/swagger`, tetapi Anda dapat menggunakan plugin mana pun pilihan Anda.

Method `generate()` menerima opsi berikut:

|                    |                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `watch`            | Apakah akan memantau proyek terhadap perubahan.                                                |
| `tsconfigPath`     | Path ke berkas `tsconfig.json`. Relatif terhadap direktori kerja saat ini (`process.cwd()`). |
| `outputDir`        | Path ke direktori tempat berkas metadata disimpan.                                             |
| `visitors`         | Array berisi visitor yang digunakan untuk menghasilkan metadata.                               |
| `filename`         | Nama berkas metadata. Secara bawaan bernilai `metadata.ts`.                                    |
| `printDiagnostics` | Apakah akan mencetak diagnostik ke konsol. Secara bawaan bernilai `true`.                      |

Terakhir, jalankan skrip `generate-metadata` di jendela terminal terpisah dengan perintah berikut:

```bash
$ npx ts-node src/generate-metadata.ts
# OR npx ts-node apps/{YOUR_APP}/src/generate-metadata.ts
```

#### Jebakan umum

Jika Anda menggunakan TypeORM, MikroORM, atau ORM lainnya dalam aplikasi Anda, Anda mungkin mengalami masalah circular import. SWC tidak menangani **circular import** dengan baik, jadi gunakan solusi sementara berikut:

```typescript
@Entity()
export class User {
  @OneToOne(() => Profile, (profile) => profile.user)
  profile: Relation<Profile>; // <--- see "Relation<>" type here instead of just "Profile"
}
```

> info **Petunjuk** Tipe `Relation` diekspor dari package `typeorm`.

Ini mencegah tipe property disimpan di metadata property dari kode yang ditranspilasi, yang menghindari masalah circular dependency.

Jika ORM Anda tidak menyediakan solusi sementara serupa, Anda dapat mendefinisikan sendiri tipe wrapper tersebut:

```typescript
/**
 * Wrapper type used to circumvent ESM modules circular dependency issue
 * caused by reflection metadata saving the type of the property.
 */
export type WrapperType<T> = T; // WrapperType === Relation
```

Untuk semua [injeksi circular dependency](/fundamentals/circular-dependency) dalam proyek Anda, Anda juga perlu menggunakan tipe wrapper kustom yang dijelaskan di atas:

```typescript
@Injectable()
export class UsersService {
  constructor(
    @Inject(forwardRef(() => ProfileService))
    private readonly profileService: WrapperType<ProfileService>,
  ) {}
}
```

### Jest + SWC

Untuk menggunakan SWC dengan Jest (test runner default untuk proyek CommonJS), instal package berikut:

```bash
$ npm i --save-dev jest @swc/core @swc/jest
```

Setelah instalasi selesai, perbarui file `package.json` atau `jest.config.js` Anda (tergantung konfigurasi Anda) dengan konten berikut:

```json
{
  "jest": {
    "transform": {
      "^.+\\.(t|j)s?$": ["@swc/jest"]
    }
  }
}
```

Selain itu, tambahkan property `transform` yaitu `legacyDecorator` dan `decoratorMetadata` ke file `.swcrc` Anda:

```json
{
  "$schema": "https://swc.rs/schema.json",
  "sourceMaps": true,
  "jsc": {
    "parser": {
      "syntax": "typescript",
      "decorators": true,
      "dynamicImport": true
    },
    "transform": {
      "legacyDecorator": true,
      "decoratorMetadata": true
    },
    "baseUrl": "./"
  },
  "minify": false
}
```

Jika Anda menggunakan plugin NestJS CLI dalam proyek Anda, Anda harus menjalankan `PluginMetadataGenerator` secara manual. Lihat bagian [Monorepo dan plugin CLI](/recipes/swc#monorepo-dan-plugin-cli) untuk mempelajari lebih lanjut.

### Vitest

[Vitest](https://vitest.dev/) adalah test runner yang cepat dan ringan yang dirancang untuk bekerja dengan Vite. Proyek NestJS baru yang menggunakan ES module (default) sudah disiapkan dengan Vitest. Bagian ini menunjukkan cara mengonfigurasi Vitest untuk melakukan build file pengujian Anda dengan SWC.

#### Instalasi

Untuk memulai, instal terlebih dahulu package yang diperlukan:

```bash
$ npm i --save-dev vitest unplugin-swc @swc/core @vitest/coverage-v8
```

#### Konfigurasi

Buat file `vitest.config.ts` di direktori root aplikasi Anda dengan konten berikut:

```ts
import { resolve } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
  },
  plugins: [
    // This is required to build the test files with SWC
    swc.vite({
      // Explicitly set the module type to avoid inheriting this value from a `.swcrc` config file
      module: { type: 'es6' },
    }),
  ],
  resolve: {
    alias: {
      // Ensure Vitest correctly resolves TypeScript path aliases
      'src': resolve(import.meta.dirname, './src'),
    },
  },
});
```

File konfigurasi ini menyiapkan environment Vitest, direktori root, dan plugin SWC. Anda juga harus membuat file konfigurasi terpisah untuk pengujian e2e (misalnya, `vitest.config.e2e.ts`), dengan field `include` tambahan yang menentukan pola glob untuk file pengujian:

```ts
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/*.e2e-spec.ts'],
    globals: true,
    root: './',
  },
  plugins: [swc.vite()],
});
```

Selain itu, Anda dapat mengatur opsi `alias` untuk mendukung path TypeScript dalam pengujian Anda:

```ts
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/*.e2e-spec.ts'],
    globals: true,
    alias: {
      '@src': './src',
      '@test': './test',
    },
    root: './',
  },
  resolve: {
    alias: {
      '@src': './src',
      '@test': './test',
    },
  },
  plugins: [swc.vite()],
});
```

### Alias path

Vitest tidak secara otomatis menyelesaikan alias path TypeScript seperti `src/`, yang dapat menyebabkan error resolusi dependensi selama pengujian. Untuk memperbaikinya, tambahkan konfigurasi `resolve.alias` berikut ke file `vitest.config.ts` Anda:

```ts
import { resolve } from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      'src': resolve(import.meta.dirname, './src'),
    },
  },
});
```

Ini memastikan bahwa Vitest menyelesaikan impor module dengan benar, sehingga mencegah error terkait dependensi yang hilang.

#### Perbarui impor pada pengujian E2E

Ubah impor pengujian E2E apa pun yang menggunakan `import * as request from 'supertest'` menjadi `import request from 'supertest'`. `supertest` adalah module CommonJS yang mengekspor sebuah fungsi, dan dalam pengaturan ES module seperti milik Vitest, impor namespace tidak dapat dipanggil, sehingga Anda memerlukan impor default.

Terakhir, perbarui skrip pengujian di file `package.json` Anda:

```json
{
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "test:cov": "vitest run --coverage",
    "test:debug": "vitest --inspect-brk --no-file-parallelism",
    "test:e2e": "vitest run --config ./vitest.config.e2e.ts"
  }
}
```

Skrip-skrip ini menjalankan pengujian, memantau perubahan, menghasilkan laporan cakupan kode, dan memulai sesi debugging. Skrip `test:e2e` menjalankan pengujian E2E dengan file konfigurasi khusus.

> info **Petunjuk** Contoh yang berfungsi tersedia di [repositori nest-vitest](https://github.com/TrilonIO/nest-vitest).
