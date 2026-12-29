### Langkah awal

Rangkaian artikel ini membahas **dasar-dasar inti** Nest. Untuk memperkenalkan komponen-komponen utama sebuah aplikasi Nest, kita akan membangun aplikasi CRUD sederhana yang fitur-fiturnya mencakup banyak hal di tingkat pengantar.

#### Bahasa

Nest ditulis dalam [TypeScript](https://www.typescriptlang.org/) dan berjalan di atas [Node.js](https://nodejs.org/en/), serta mendukung TypeScript maupun JavaScript biasa. Karena Nest mengandalkan fitur-fitur bahasa terbaru, penggunaannya dengan JavaScript biasa memerlukan [Babel](https://babeljs.io/).

Sebagian besar contoh dalam dokumentasi ini menggunakan TypeScript, tetapi Anda dapat **mengubah cuplikan kode mana pun** ke sintaksis JavaScript biasa melalui tombol pilihan bahasa di sudut kanan atas cuplikan kode.

#### Prasyarat

Pastikan [Node.js](https://nodejs.org) sudah terinstal di sistem operasi Anda. Menjalankan aplikasi Nest memerlukan **v20.19 atau lebih baru** (atau **v22.12+** pada lini 22.x). Generator Nest CLI (seperti `nest new` dan `nest generate`) memerlukan **v22.22.3+, v24.15+, atau v26+**. Kami menyarankan rilis LTS aktif terbaru, yang memenuhi kedua persyaratan tersebut.

#### Penyiapan

Cara tercepat untuk menyiapkan proyek baru adalah dengan [Nest CLI](/cli/overview). Dengan [npm](https://www.npmjs.com/) terinstal, jalankan perintah berikut di terminal Anda:

```bash
$ npm i -g @nestjs/cli
$ nest new project-name
```

CLI akan menanyakan sistem module yang ingin digunakan: ESM (default), yang menggunakan Vitest sebagai test runner, atau CommonJS, yang menggunakan Jest. Berikan `--type esm` atau `--type cjs` untuk memilih tanpa ditanya.

CLI juga akan menanyakan apakah Anda ingin menyiapkan [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe'), platform observabilitas resmi untuk Nest. Jika Anda menjawab ya, proyek yang dibuat akan menyertakan SDK `@nestjs/observe`, yang sudah terhubung ke `AppModule` dan `NestFactory.create()`. Di terminal interaktif, prompt ini secara default bernilai ya; tanpa terminal interaktif, seperti di CI atau shell coding agent, prompt ini dilewati dan Observe akan ditambahkan tanpa mengirim data apa pun hingga Anda menautkan proyek. Berikan `--observe` atau `--no-observe` untuk melewati prompt tersebut. Lihat bab [Observabilitas](/observability/overview) untuk mengetahui apa saja yang dicakup oleh Observe.

Jika Anda menyiapkan Observe, CLI kemudian akan menawarkan untuk menautkan proyek baru tersebut setelah dependensi selesai diinstal. Jika diterima, CLI akan mencetak kode untuk disetujui di [observe.nestjs.com/link](https://www.observe.nestjs.com/link 'Link a project to NestJS Observe') (daftar terlebih dahulu jika Anda belum memiliki akun; paket gratis tidak memerlukan detail pembayaran), lalu CLI akan menuliskan app key dan secret ke dalam `.env` dan membuat setiap skrip `nest start` (`start`, `start:dev`, dan `start:debug`) memuatnya. Request, background job, error, dan distributed trace akan mulai dilaporkan saat Anda menjalankan aplikasi berikutnya. Untuk menautkan nanti, atau ketika CLI tidak menawarkannya (tanpa terminal, atau dengan `--skip-install`), jalankan `npx @nestjs/observe link` di direktori proyek - lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal).

CLI juga menanyakan coding agent mana yang harus mendapatkan agent skills resmi NestJS (semuanya secara default). Lihat [Coding agents](/first-steps#agen-coding).

Untuk membuat proyek di folder saat ini sebagai gantinya, dari skrip atau shell coding agent, jalankan:

```bash
$ npx @nestjs/cli new . --skip-git --package-manager npm
```

Tanpa terminal, CLI tidak menanyakan apa pun dan menggunakan pengaturan default yang dijelaskan di atas: ESM, Observe, serta agent skills untuk Codex, Cursor, dan Claude Code.

> info **Petunjuk** Proyek baru dibuat dengan mode [strict](https://www.typescriptlang.org/tsconfig#strict) TypeScript aktif. Untuk menonaktifkannya, atur `"strict": false` di dalam `tsconfig.json` yang dihasilkan.

CLI akan membuat direktori `project-name`, menginstal dependensi, menghasilkan beberapa berkas boilerplate, dan mengisi direktori `src/` dengan beberapa berkas inti.

<div class="file-tree">
  <div class="item">src</div>
  <div class="children">
    <div class="item">app.controller.spec.ts</div>
    <div class="item">app.controller.ts</div>
    <div class="item">app.module.ts</div>
    <div class="item">app.service.ts</div>
    <div class="item">main.ts</div>
  </div>
</div>

Tabel berikut menjelaskan berkas-berkas inti tersebut:

|                          |                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `app.controller.ts`      | Controller dasar dengan satu route.                                                                 |
| `app.controller.spec.ts` | Unit test untuk controller tersebut.                                                                |
| `app.module.ts`          | Root module dari aplikasi.                                                                          |
| `app.service.ts`         | Service dasar dengan satu method.                                                                   |
| `main.ts`                | Berkas masuk aplikasi. Berkas ini menggunakan `NestFactory` untuk membuat instance aplikasi Nest. |

Berkas `main.ts` berisi fungsi async yang melakukan **bootstrap** pada aplikasi:

```typescript
@@filename(main)

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Untuk membuat instance aplikasi Nest, gunakan `NestFactory` from `@nestjs/core`, yang menyediakan beberapa method untuk keperluan ini. Method `create()` mengembalikan objek aplikasi yang mengimplementasikan interface `INestApplication`. Method-method dari objek ini dijelaskan pada bab-bab berikutnya. Pada contoh `main.ts` di atas, aplikasi memulai HTTP listener dan menunggu request HTTP yang masuk.

Struktur proyek yang dihasilkan oleh Nest CLI menganjurkan konvensi untuk menyimpan setiap module di dalam direktorinya sendiri.

> info **Petunjuk** Secara default, jika terjadi error saat aplikasi sedang dibuat, proses akan keluar dengan kode `1`. Agar error tersebut dilempar (thrown) sebagai gantinya, nonaktifkan opsi `abortOnError` (misalnya, `NestFactory.create(AppModule, {{ '{' }} abortOnError: false {{ '}' }})`).

<app-banner-courses></app-banner-courses>

#### Platform

Nest dirancang agar tidak bergantung pada platform tertentu (platform-agnostic). Independensi platform memungkinkan Anda membuat bagian logika yang dapat digunakan kembali di berbagai jenis aplikasi. Nest dapat bekerja dengan framework HTTP Node.js mana pun setelah adapter-nya dibuat. Tiga platform HTTP didukung secara bawaan: [Express](https://expressjs.com/), [Fastify](https://www.fastify.io), dan module [`node:http`](https://nodejs.org/api/http.html) bawaan Node.js. Pilih yang paling sesuai dengan kebutuhan Anda (lihat [HTTP adapter](/http/performance)).

|                    |                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `platform-express` | [Express](https://expressjs.com/) adalah framework web minimalis yang terkenal untuk Node.js. Ini adalah library yang telah teruji di lingkungan produksi dengan sumber daya komunitas yang luas. Nest menggunakan package `@nestjs/platform-express` secara default, sehingga tidak diperlukan penyiapan tambahan. |
| `platform-fastify` | [Fastify](https://www.fastify.io/) adalah framework berkinerja tinggi dengan overhead rendah yang berfokus pada efisiensi dan kecepatan. Untuk mempelajari cara menggunakannya, lihat [Fastify adapter](/http/performance#fastify-adapter). |
| `platform-node`    | `NodeAdapter` menjalankan Nest secara langsung di atas module `node:http` milik Node.js, dan merupakan yang tercepat di antara ketiganya. Objek request dan response-nya dilengkapi helper bergaya Express, sehingga sebagian besar middleware Express dapat bekerja dengannya. Kami merekomendasikannya mulai dari v12.3, dan ini akan menjadi default di v13. Untuk mempelajari cara menggunakannya, lihat [Node adapter](/http/performance#node-adapter). |

Setiap platform menyediakan interface aplikasinya sendiri: masing-masing `NestExpressApplication`, `NestFastifyApplication`, dan `NestNodeApplication`.

Mulai dari v12.6, saat Anda meneruskan instance adapter ke method `NestFactory.create()`, tipe objek `app` disimpulkan darinya, sehingga objek tersebut mengekspos method-method yang hanya tersedia di platform tersebut. Tanpa adapter, Nest berjalan di atas Express, dan objek `app` mengekspos method Express setelah Anda meneruskan tipe, seperti pada contoh di bawah ini. Anda tidak **perlu** menentukan tipe **kecuali** jika ingin mengakses API platform yang mendasarinya.

```typescript
const app = await NestFactory.create<NestExpressApplication>(AppModule);
```

##### Menggunakan Node adapter

Mulai v12.3, kami merekomendasikan untuk menjalankan aplikasi baru pada Node adapter. Ini belum menjadi bawaan, jadi instal package tersebut:

```bash
$ npm i --save @nestjs/platform-node
```

Kemudian teruskan instance `NodeAdapter` ke `NestFactory.create()` di dalam berkas `main.ts`:

```typescript
@@filename(main)
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module.js';

async function bootstrap() {
  // A NestNodeApplication, inferred from the adapter
  const app = await NestFactory.create(AppModule, new NodeAdapter());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
@@switch
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, new NodeAdapter());
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Tidak ada hal lain di dalam aplikasi yang berubah: controller, provider, dan sebagian besar middleware Express bekerja sebagaimana mestinya. Lihat [Node adapter](/http/performance#node-adapter) untuk beberapa hal yang berbeda dari Express.

Pengujian end-to-end yang dihasilkan oleh CLI (`test/app.e2e-spec.ts`) membuat aplikasinya sendiri, yang berjalan pada Express kecuali Anda meneruskan adapter. Teruskan juga `new NodeAdapter()` ke pemanggilan `createNestApplication()`-nya, sehingga pengujian berjalan pada adapter yang sama dengan aplikasi.

#### Menjalankan aplikasi

Setelah instalasi selesai, jalankan perintah berikut untuk memulai aplikasi dan mendengarkan request HTTP masuk:

```bash
$ npm run start
```

> info **Petunjuk** Untuk mempercepat build pengembangan, gunakan [SWC builder](/recipes/swc) dengan meneruskan flag `-b swc` ke skrip `start`: `npm run start -- -b swc`.

Perintah ini memulai server HTTP pada port yang didefinisikan di dalam berkas `src/main.ts` (`3000`, kecuali variabel lingkungan `PORT` telah diatur). Setelah aplikasi berjalan, buka browser Anda dan arahkan ke `http://localhost:3000/`. Anda seharusnya melihat pesan `Hello World!`.

Untuk memantau perubahan pada berkas-berkas Anda, jalankan aplikasi dengan perintah berikut sebagai gantinya:

```bash
$ npm run start:dev
```

Perintah ini memantau berkas-berkas Anda dan, setiap kali berubah, melakukan kompilasi ulang serta memulai ulang server.

#### Linting dan pemformatan

[Nest CLI](/cli/overview) bertujuan untuk menyiapkan alur kerja pengembangan yang andal dan skalabel. Untuk alur kerja bawaan yang cepat, proyek TypeScript yang dihasilkan sudah dilengkapi **linter** dan **formatter** kode yang terinstal sebelumnya: masing-masing [oxlint](https://oxc.rs/docs/guide/usage/linter.html) dan [Prettier](https://prettier.io/).

> info **Petunjuk** Tidak yakin apa perbedaan antara formatter dan linter? Lihat [perbandingan](https://prettier.io/docs/en/comparison.html) milik Prettier.

Untuk lingkungan headless tempat IDE tidak digunakan (integrasi berkelanjutan, Git hooks, dll.), proyek menyertakan skrip `npm` siap pakai yang menjalankan [`oxlint`](https://www.npmjs.com/package/oxlint) dan [`prettier`](https://www.npmjs.com/package/prettier):

```bash
# Lint with oxlint
$ npm run lint

# Format with prettier
$ npm run format
```

#### Agen coding

Proyek yang dihasilkan oleh `nest new` telah dikonfigurasi untuk agen coding seperti Codex, Cursor, dan Claude Code. Proyek tersebut menyertakan berkas `AGENTS.md`, yang memberi tahu agen tentang proyek dan mengarahkannya ke dokumentasi ini, serta [NestJS agent skills](https://github.com/nestjs/agent-skills) resmi. [Agent Skills](https://agentskills.io) ini mencakup memulai proyek, menambahkan fitur, autentikasi dan otorisasi, data, pengujian, dan produksi, dengan API terkini dan kesalahan yang masih lolos pengujian. Agen memuat skill secara mandiri ketika tugasnya sesuai. Agen juga dapat membaca dokumentasi ini sebagai markdown: [llms.txt](https://docs.nestjs.com/llms.txt) mengindeks setiap bab.

Secara bawaan, `nest new` menambahkan skill ke `.agents/skills` dan `.claude/skills`, untuk Codex, Cursor, dan Claude Code. Untuk memilih agen, teruskan `--skills` (misalnya, `--skills cursor` atau `--skills claude,agents`), atau teruskan `--skip-skills` untuk mengecualikan skill. Lihat [opsi perintah `new`](/cli/usages#nest-new).

Ketika agen menjalankan `nest new`, tidak ada yang menjawab prompt, sehingga proyek mendapatkan pengaturan bawaan: [NestJS Observe](/observability/overview) disiapkan tetapi belum ditautkan, dan tidak mengirim apa pun sampai ditautkan. Output CLI dan berkas `AGENTS.md` yang dihasilkan meminta agen memberi tahu Anda untuk menjalankan `npx @nestjs/observe link`, yang menautkan proyek setelah Anda menyetujui kode di browser. Teruskan `--no-observe` untuk mengecualikan Observe.

Untuk menambahkan skill ke proyek yang sudah ada, atau memperbaruinya ke versi terbaru, jalankan:

```bash
$ npx @nestjs/skills@latest add
```

Ini menyalin skill ke `.agents/skills`, yang dibaca oleh Codex dan Cursor. Teruskan `--agent claude` untuk menyalinnya ke `.claude/skills` bagi Claude Code, `--agent all` untuk keduanya, atau `--global` untuk menginstalnya bagi setiap proyek di mesin Anda. Di Claude Code, skill tersebut juga tersedia sebagai plugin:

```bash
$ claude plugin marketplace add nestjs/agent-skills
$ claude plugin install nestjs@nestjs
```

#### Menambahkan fitur

Login, basis data, tugas latar belakang, email, penyimpanan berkas, dan sebagian besar fitur lainnya berasal dari package pihak pertama: instal salah satunya dengan npm dan impor module-nya. [Batteries included](/faq/batteries-included) mencantumkan package untuk setiap kebutuhan, dan [tutorial](/tutorials/overview) membangun aplikasi lengkap menggunakannya, selangkah demi selangkah.
