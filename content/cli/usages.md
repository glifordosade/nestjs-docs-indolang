### Referensi perintah CLI

#### nest new

Membuat proyek Nest baru (mode standar), atau dengan `--minimal` sebuah [proyek satu file](/cli/usages#proyek-satu-file).

```bash
$ nest new <name> [options]
$ nest n <name> [options]
```

##### Deskripsi

Membuat dan menginisialisasi proyek Nest baru. Perintah ini meminta informasi apa pun yang tidak Anda berikan sebagai opsi: nama proyek, package manager, sistem module (ESM atau CommonJS), apakah akan menyiapkan [NestJS Observe](/observability/overview), dan coding agent mana yang mendapatkan [NestJS agent skills](/first-steps#agen-coding). Setiap pertanyaan memiliki opsi untuk menjawabnya.

> info **Petunjuk** Perintah ini tidak menampilkan prompt ketika stdin atau stdout bukan terminal, ketika variabel lingkungan `CI` diatur, atau ketika Anda meneruskan `--no-interactive` (untuk terminal yang tampak interaktif tetapi tidak ada yang menjawab, seperti milik coding agent). Perintah ini kemudian menggunakan nilai bawaan untuk setiap pertanyaan yang tidak Anda jawab dengan opsi: nama `nest-app`, package manager yang menjalankan CLI (atau npm), ESM, Observe disiapkan (tidak mengirim apa pun sampai Anda menautkan proyek), dan agent skills untuk Codex, Cursor dan Claude Code. Perintah ini mencetak setiap nilai bawaan yang digunakan, misalnya `Not prompting, so @nestjs/observe is set up (it sends nothing until you run npx @nestjs/observe link). Pass --no-observe to skip it.`

> info **Petunjuk** Memilih **ESM** melakukan scaffold proyek ESM-first yang menggunakan Vitest untuk pengujian. Memilih **CommonJS** melakukan scaffold tata letak tradisional yang menggunakan Jest. Kedua varian menggunakan oxlint untuk linting.

Perintah ini:

- Membuat folder dengan `<name>` yang diberikan, atau menggunakan folder saat ini dengan `nest new .`. Di dalam folder yang sudah berisi file, file yang tidak disertakan proyek dibiarkan saja, `README.md` dan `.gitignore` yang sudah ada tetap dipertahankan, dan jika ada file lain yang akan ditimpa, perintah akan mencantumkannya dan berhenti sebelum menulis apa pun. Repository git yang sudah ada tetap dipertahankan apa adanya.
- Mengisi folder dengan file konfigurasi
- Membuat subfolder untuk kode sumber (`/src`) dan pengujian end-to-end (`/test`, kecuali Anda meneruskan `--skip-tests` atau `--minimal`)
- Mengisi subfolder dengan file bawaan untuk komponen aplikasi dan pengujian
- Jika Observe disiapkan, menawarkan untuk menautkan proyek ke sana setelah dependensi terpasang (hanya di terminal interaktif). Menyetujuinya akan menjalankan `npx @nestjs/observe link`, yang menulis app key dan secret ke dalam `.env` - lihat [Menautkan dari terminal](/observability/sdk#menautkan-dari-terminal). Tanpa terminal, perintah tersebut dicetak sebagai gantinya, disertai baris yang meminta coding agent untuk memberi tahu Anda agar menjalankannya

##### Argumen

| Argumen  | Deskripsi                   |
| -------- | --------------------------- |
| `<name>` | Nama proyek baru tersebut   |

##### Opsi

| Opsi | Deskripsi |
| ---- | --------- |
| `--directory [directory]` | Direktori tujuan. |
| `--dry-run` | Laporkan perubahan yang akan dilakukan, tanpa mengubah sistem file.<br/> Alias: `-d` |
| `--skip-git` | Lewati inisialisasi repositori git.<br/> Alias: `-g` |
| `--skip-install` | Lewati instalasi package.<br/> Alias: `-s` |
| `--skip-tests` | Buat proyek tanpa pengujian: tanpa file spec atau e2e, tanpa konfigurasi Vitest atau Jest, skrip pengujian, atau dependensi pengujian. Berbeda dengan `--minimal`, opsi ini tetap mempertahankan file module, controller, dan service.<br/> Alias: `-t` |
| `--package-manager [package-manager]` | Package manager yang digunakan: `npm`, `yarn`, `pnpm`, atau `bun`. Package manager harus terpasang secara global.<br/> Alias: `-p` |
| `--language [language]` | Bahasa pemrograman: `TS` (bawaan) atau `JS`. Nilai tidak peka huruf besar/kecil, dan `typescript` / `javascript` juga diterima.<br/> Alias: `-l` |
| `--type [type]` | Sistem module: `esm` (bawaan, diuji dengan Vitest) atau `cjs` (diuji dengan Jest). `--minimal` hanya mendukung ESM, sehingga `--minimal --type cjs` ditolak. |
| `--collection [collectionName]` | Koleksi schematics yang digunakan. Berikan nama package dari package npm yang sudah terpasang yang berisi schematic tersebut.<br/> Alias: `-c` |
| `--strict` | Aktifkan mode `strict` TypeScript (dengan `strictPropertyInitialization` dinonaktifkan) di `tsconfig.json` yang dihasilkan. Aktif secara bawaan, dan tidak ada flag untuk menonaktifkannya: untuk menonaktifkan, atur `"strict": false` di `tsconfig.json` setelah membuat proyek. |
| `--format` | Format file yang dihasilkan menggunakan Prettier. |
| `--observe` / `--no-observe` | Siapkan SDK `@nestjs/observe`, atau lewati, tanpa diminta konfirmasi. Hilangkan keduanya agar diminta konfirmasi di terminal interaktif (prompt secara bawaan memilih ya). Saat `nest new` tidak menampilkan prompt (tanpa terminal, `CI` diatur, atau `--no-interactive`), Observe akan disiapkan, dan tidak mengirim apa pun hingga Anda menautkan proyek; berikan `--no-observe` untuk melewatinya. |
| `--skills <agents>` | Tambahkan [agent skills NestJS](https://github.com/nestjs/agent-skills) resmi untuk coding agent berikut, dipisahkan dengan koma: `all` (`.agents/skills` dan `.claude/skills`, untuk Codex, Cursor, dan Claude Code), `agents` (`.agents/skills`), `claude` (`.claude/skills`), `cursor` (`.cursor/skills`), atau `none`. Hilangkan opsi ini agar diminta konfirmasi di terminal interaktif (prompt secara bawaan memilih `all`). Saat `nest new` tidak menampilkan prompt (tanpa terminal, `CI` diatur, atau `--no-interactive`), `all` akan digunakan. Dengan `--skip-install`, skills tidak dipasang dan perintah untuk memasangnya akan dicetak. |
| `--skip-skills` | Jangan tambahkan agent skills NestJS. Sama dengan `--skills none`. |
| `--no-interactive` | Jangan pernah tampilkan prompt: jawab setiap pertanyaan yang tidak dijawab oleh flag dengan nilai bawaannya (nama `nest-app`, package manager yang menjalankan CLI atau jika tidak ada maka npm, ESM, Observe disiapkan, dan agent skills untuk `all`), lalu cetak nilai bawaan yang digunakan. CLI juga tidak menampilkan prompt tanpa terminal pada stdin dan stdout, atau saat `CI` diatur; gunakan flag ini untuk terminal yang terlihat interaktif tetapi tidak ada yang menjawab, seperti terminal milik coding agent. |
| `--minimal` | Hasilkan aplikasi yang kodenya hanya terdiri dari satu file, `src/main.ts`, tanpa pengujian, linter, atau formatter. Lihat [Proyek satu file](/cli/usages#proyek-satu-file). Hanya mendukung TypeScript dan ESM. |

##### Proyek satu file

`nest new <name> --minimal` menghasilkan aplikasi Nest sungguhan tanpa tata letak di sekitarnya, untuk proyek kecil atau versi pertama:

```bash
src/main.ts      # a service, a controller, a module and the bootstrap call
package.json     # build, start, start:dev and start:prod scripts
tsconfig.json
.gitignore
AGENTS.md
```

```typescript
import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

@Injectable()
class AppService {
  getHello(): string {
    return 'Hello World!';
  }
}

@Controller()
class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}

@Module({
  controllers: [AppController],
  providers: [AppService],
})
class AppModule {}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

Jalankan dengan `npm run start:dev`. Perintah ini berjalan melalui CLI, seperti proyek Nest lainnya, karena kompiler TypeScript harus memancarkan metadata decorator agar injection berdasarkan tipe dapat bekerja. Pada alat yang tidak memancarkannya, seperti `tsx`, `appService` di atas bernilai `undefined`.

Tidak ada `nest-cli.json`, karena pengaturan bawaan CLI sudah menggambarkan tata letak ini, dan tidak ada pengujian, linter, formatter, maupun README. Tambahkan mana pun yang Anda perlukan saat membutuhkannya.

`nest generate` bekerja di sini seperti di tempat lain. Karena tidak ada file `*.module.ts` untuk mendaftarkan berbagai komponen, perintah ini menggunakan module di `src/main.ts`:

```bash
$ nest g resource users
```

Perintah ini menulis `src/users/` dan menambahkan `UsersModule` ke bagian import di `src/main.ts`. File spec dilewati selama `package.json` tidak mencantumkan `@nestjs/testing`: pasang package tersebut, atau berikan `--spec`, untuk mendapatkannya. Saat `src/main.ts` mulai panjang, pindahkan module ke `src/app.module.ts` dan ekspor, maka `nest generate` akan mendaftarkan komponen di sana.

`nest generate` mencari class `@Module()`. Jika Anda mengganti `AppModule` dengan metadata yang diteruskan ke `NestFactory.create()` (lihat [Root module dari metadata](/modules#root-module-dari-metadata)), perintah ini tetap menulis file-file tersebut, tetapi memperingatkan bahwa ia tidak menemukan module dan tidak mendaftarkan apa pun.

Opsi lain pada `nest new` tetap berlaku, dengan beberapa perbedaan berikut:

- `--language js` ditolak. JavaScript memerlukan Babel dan file entri tersendiri untuk menjalankan decorator, sehingga proyek tidak lagi berupa satu file.
- Proyek selalu menggunakan ESM, dan Anda tidak akan diminta memilih sistem module. Untuk CommonJS, buat proyek standar.
- `--observe` menghubungkan SDK ke `src/main.ts`. `npx @nestjs/observe link` kemudian menulis pasangan kunci seperti biasa. Tanpa `--observe`, menambahkan SDK di kemudian hari memerlukan [tiga perubahan pada panduan cepatnya](https://observe.nestjs.com/documentation/sdk#quick-start), karena `link` mencari root module di dalam file yang diimpor oleh `main.ts`.
- `--skip-tests` tidak memiliki apa pun untuk dilewati.

#### nest generate

Menghasilkan dan/atau memodifikasi file berdasarkan sebuah schematic.

```bash
$ nest generate <schematic> <name> [options]
$ nest g <schematic> <name> [options]
```

##### Argumen

| Argumen | Deskripsi |
| ------- | --------- |
| `<schematic>` | `schematic` atau `collection:schematic` yang akan dihasilkan. Lihat tabel di bawah untuk schematics yang tersedia. |
| `<name>` | Nama komponen yang dihasilkan. Jika dihilangkan, schematic akan menanyakannya. Saat CLI tidak menampilkan prompt (lihat `--no-interactive`), nama wajib diberikan. |

##### Schematics

| Nama | Alias | Deskripsi |
| ---- | ----- | --------- |
| `app` | | Hasilkan aplikasi baru dalam sebuah monorepo (mengubah struktur mode standar menjadi monorepo). |
| `library` | `lib` | Hasilkan library baru dalam sebuah monorepo (mengubah struktur mode standar menjadi monorepo). |
| `class` | `cl` | Hasilkan class baru. |
| `controller` | `co` | Hasilkan deklarasi controller. |
| `decorator` | `d` | Hasilkan decorator kustom. Mulai v12, decorator yang dihasilkan menggunakan bentuk `Reflector.createDecorator()`. |
| `filter` | `f` | Hasilkan deklarasi filter. |
| `gateway` | `ga` | Hasilkan deklarasi gateway. |
| `guard` | `gu` | Hasilkan deklarasi guard. |
| `interface` | `itf` | Hasilkan sebuah interface. |
| `interceptor` | `itc` | Hasilkan deklarasi interceptor. |
| `middleware` | `mi` | Hasilkan deklarasi middleware. |
| `module` | `mo` | Hasilkan deklarasi module. |
| `pipe` | `pi` | Hasilkan deklarasi pipe. |
| `provider` | `pr` | Hasilkan deklarasi provider. |
| `resolver` | `r` | Hasilkan deklarasi resolver. |
| `resource` | `res` | Hasilkan resource CRUD baru (hanya TypeScript). Lihat [generator CRUD (resource)](/recipes/crud-generator). |
| `service` | `s` | Hasilkan deklarasi service. |

##### Opsi

| Opsi                            | Deskripsi                                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `--dry-run`                     | Melaporkan perubahan yang akan dibuat, tanpa mengubah filesystem.<br/> Alias: `-d`                              |
| `--project [project]`           | Proyek tempat elemen harus ditambahkan. Dalam monorepo, ketika CLI tidak menampilkan prompt, proyek default yang akan digunakan.<br/> Alias: `-p`|
| `--flat`                        | Jangan membuat folder untuk elemen tersebut.                                                                    |
| `--no-flat`                     | Membuat folder untuk elemen tersebut.                                                                           |
| `--collection [collectionName]` | Koleksi schematics yang akan digunakan. Berikan nama package dari package npm terinstal yang berisi schematic.<br/> Alias: `-c` |
| `--spec`                        | Membuat file spec (default, kecuali `package.json` tidak mencantumkan `@nestjs/testing`).                       |
| `--no-spec`                     | Melewati pembuatan file spec.                                                                                   |
| `--spec-file-suffix [suffix]`   | Menggunakan akhiran kustom untuk file spec.                                                                     |
| `--skip-import`                 | Melewati proses impor elemen yang dihasilkan ke dalam module terdekatnya.                                       |
| `--format`                      | Memformat file yang dihasilkan menggunakan Prettier.                                                            |
| `--type <type>`                 | (khusus `resource`) Lapisan transport: `rest`, `graphql-code-first`, `graphql-schema-first`, `microservice`, atau `ws`. |
| `--crud [value]`                | (khusus `resource`) Apakah akan membuat entry point CRUD (`true` atau `false`).                                 |
| `--no-crud`                     | (khusus `resource`) Membuat resource tanpa entry point CRUD. Sama dengan `--crud false`.                        |
| `--prefix <prefix>`             | (khusus `library`) Awalan path impor dari library (default: `@app`, atau `defaultLibraryPrefix` di `nest-cli.json`).|
| `--no-interactive`              | Jangan pernah menampilkan prompt: gunakan nilai default untuk setiap pertanyaan yang tidak dijawab oleh opsi, dan cetak default yang digunakan (misalnya, `Not prompting, so using the defaults: --type rest, --crud.`). `<name>` yang hilang merupakan sebuah error. CLI juga tidak menampilkan prompt ketika stdin atau stdout bukan terminal, atau ketika `CI` diatur. Opsi ini diteruskan ke schematics, sehingga pertanyaan mereka sendiri (seperti yang ada pada `resource`) juga tidak ditanyakan.|

#### nest build

Mengompilasi aplikasi atau workspace ke dalam folder output.

Perintah `build` juga bertanggung jawab untuk:

- memetakan path (jika Anda menggunakan alias path) melalui `tsconfig-paths`
- menganotasi DTO dengan decorator OpenAPI (jika plugin CLI `@nestjs/swagger` diaktifkan)
- menganotasi DTO dengan decorator GraphQL (jika plugin CLI `@nestjs/graphql` diaktifkan)

```bash
$ nest build [name...] [options]
```

##### Argumen

| Argumen     | Deskripsi                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------- |
| `[name...]` | Nama proyek yang akan di-build. Berikan beberapa nama untuk mem-build beberapa proyek. Jika dihilangkan, proyek default yang akan di-build. |

##### Opsi

| Opsi                    | Deskripsi                                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--path [path]`         | Path ke file `tsconfig`. <br/>Alias `-p`                                                                                                                                                   |
| `--config [path]`       | Path ke file konfigurasi `nest-cli`. <br/>Alias `-c`                                                                                                                                       |
| `--watch`               | Jalankan dalam mode watch (live-reload).<br /> Dengan compiler `tsc`, Anda dapat mengetik `rs` untuk memulai ulang aplikasi (ketika opsi `manualRestart` diatur ke `true`). <br/>Alias `-w` |
| `--builder [name]`      | Builder yang akan digunakan untuk kompilasi (`tsc`, `swc`, atau `rspack`). <br/>Alias `-b`                                                                                                 |
| `--webpack`             | Flag lawas yang sudah tidak digunakan lagi (deprecated) untuk kompilasi berbasis webpack. Gunakan `--builder rspack` atau builder eksplisit lainnya sebagai gantinya.                     |
| `--webpackPath [path]`  | Path lawas yang sudah tidak digunakan lagi (deprecated) ke file konfigurasi webpack. Gunakan konfigurasi yang didukung oleh builder yang Anda pilih sebagai gantinya.                     |
| `--rspackPath [path]`   | Path ke file konfigurasi Rspack.                                                                                                                                                          |
| `--tsc`                 | Paksa penggunaan `tsc` untuk kompilasi.                                                                                                                                                    |
| `--watchAssets`         | Pantau file non-TS (aset seperti file `.graphql`). Lihat [Aset](/cli/monorepo#assets) untuk detail selengkapnya.                                                                           |
| `--type-check`          | Aktifkan pemeriksaan tipe (ketika SWC digunakan).                                                                                                                                          |
| `--no-type-check`       | Nonaktifkan pemeriksaan tipe (ketika SWC digunakan).                                                                                                                                       |
| `--bundle-dependencies` | Gabungkan (bundle) `node_modules` ke dalam output (ketika Rspack digunakan). Menimpa `compilerOptions.bundleDependencies`, namun tetap mempertahankan daftar `exclude`-nya. |
| `--no-bundle-dependencies` | Kecualikan `node_modules` dari output (ketika Rspack digunakan). Menimpa `compilerOptions.bundleDependencies`. |
| `--emit-declarations`   | Hasilkan file deklarasi (`.d.ts`) saat menggunakan builder SWC.                                                                                                                            |
| `--all`                 | Build semua proyek dalam sebuah monorepo.                                                                                                                                                  |
| `--parallel [concurrency]` | Build proyek secara paralel (gunakan dengan `--all`). Berikan bilangan bulat positif untuk membatasi konkurensi, atau hilangkan nilainya untuk konkurensi tanpa batas.                    |
| `--silent`              | Sembunyikan log informasi dari compiler.                                                                                                                                                   |
| `--preserveWatchOutput` | Pertahankan output konsol lama dalam mode watch alih-alih membersihkan layar. (khusus mode watch `tsc`)                                                                                    |

#### nest start

Mengompilasi dan menjalankan aplikasi (atau proyek default dalam workspace).

```bash
$ nest start [name] [options]
```

##### Argumen

| Argumen | Deskripsi                                                          |
| -------- | -------------------------------------------------------------------- |
| `[name]` | Nama proyek yang akan dijalankan. Jika dihilangkan, proyek default yang dijalankan. |

##### Opsi

| Opsi                  | Deskripsi                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `--path [path]`         | Jalur ke berkas `tsconfig`. <br/>Alias `-p`                                                                                           |
| `--config [path]`       | Jalur ke berkas konfigurasi `nest-cli`. <br/>Alias `-c`                                                                             |
| `--watch`               | Jalankan dalam mode watch (live-reload). <br/>Alias `-w`                                                                                   |
| `--builder [name]`      | Builder yang digunakan untuk kompilasi (`tsc`, `swc`, atau `rspack`). <br/>Alias `-b`                                                      |
| `--preserveWatchOutput` | Pertahankan output konsol lama dalam mode watch alih-alih membersihkan layar. (Khusus mode watch `tsc`)                                 |
| `--watchAssets`         | Jalankan dalam mode watch (live-reload), memantau berkas non-TS (aset). Lihat [Aset](/cli/monorepo#assets) untuk detail lebih lanjut.              |
| `--debug [hostport]`    | Jalankan dalam mode debug (dengan flag `--inspect`). <br/>Alias `-d`                                                                     |
| `--webpack`             | Flag lama yang sudah usang untuk kompilasi berbasis webpack. Gunakan `--builder rspack` atau builder eksplisit lainnya sebagai gantinya.                |
| `--webpackPath [path]`  | Jalur lama yang sudah usang ke berkas konfigurasi webpack. Gunakan konfigurasi yang didukung oleh builder pilihan Anda sebagai gantinya.          |
| `--rspackPath [path]`   | Jalur ke berkas konfigurasi Rspack.                                                                                              |
| `--tsc`                 | Paksa penggunaan `tsc` untuk kompilasi.                                                                                            |
| `--type-check`          | Aktifkan pemeriksaan tipe (saat SWC digunakan).                                                                                           |
| `--no-type-check`       | Nonaktifkan pemeriksaan tipe (saat SWC digunakan).                                                                                          |
| `--bundle-dependencies` | Bundel `node_modules` ke dalam output (saat Rspack digunakan). Menimpa `compilerOptions.bundleDependencies`, tetapi tetap mempertahankan daftar `exclude`-nya. |
| `--no-bundle-dependencies` | Kecualikan `node_modules` dari output (saat Rspack digunakan). Menimpa `compilerOptions.bundleDependencies`. |
| `--emit-declarations`   | Hasilkan berkas deklarasi (`.d.ts`) saat menggunakan builder SWC.                                                                       |
| `--silent`              | Sembunyikan log informasi kompiler.                                                                                              |
| `--sourceRoot [sourceRoot]` | Akar kode sumber (menimpa pengaturan `sourceRoot` di `nest-cli.json`).                                               |
| `--entryFile [entryFile]` | Berkas entry yang akan dijalankan (menimpa pengaturan `entryFile` di `nest-cli.json`).                                                        |
| `--exec [binary]`       | Biner yang akan dijalankan (default: `node`). <br/>Alias `-e`                                                                                   |
| `--no-shell`            | Jangan jalankan child process di dalam shell (lihat dokumentasi Node.js `child_process.spawn()`).                               |
| `--env-file [path]`     | Muat variabel lingkungan dari berkas, relatif terhadap direktori saat ini, dan ekspos ke aplikasi melalui `process.env`. Ulangi opsi ini untuk memuat beberapa berkas. Berkas yang tidak ada akan dilewati dengan pemberitahuan. |
| `-- [key=value]`        | Argumen baris perintah yang dapat dibaca aplikasi dari `process.argv`.                                                          |

#### nest add

Mengimpor library yang telah dikemas sebagai **nest library**, serta menjalankan schematic instalasinya.

```bash
$ nest add <name> [options]
```

##### Argumen

| Argumen | Deskripsi                        |
| -------- | ---------------------------------- |
| `<name>` | Nama library yang akan diimpor. |

##### Opsi

| Opsi                | Deskripsi                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `--dry-run`           | Laporkan perubahan yang akan dilakukan tanpa mengubah sistem berkas.<br/> Alias: `-d` |
| `--skip-install`      | Lewati instalasi package.<br/> Alias: `-s`                                              |
| `--project [project]` | Proyek tujuan tempat library akan ditambahkan.<br/> Alias: `-p`                            |

#### nest upgrade

Memutakhirkan proyek yang sudah ada ke versi mayor NestJS terbaru.

```bash
$ nest upgrade [options]
$ nest update [options]
```

##### Deskripsi

Dijalankan dari root proyek NestJS v11, `nest upgrade` memperbarui dependensi Anda ke v12 dan menerapkan bagian mekanis dari migrasi:

- Menolak berjalan pada rilis Node.js yang tidak memiliki `require(esm)` (versi lebih lama dari v20.19, atau v22.x yang lebih lama dari v22.12)
- Menaikkan setiap package `@nestjs/*` yang dikenali ke versi mayor yang kompatibel dengan v12 (`@nestjs/graphql`, `@nestjs/apollo`, dan `@nestjs/mercurius` naik ke v14), dan melaporkan package `@nestjs/*` lain yang tidak dikenali agar Anda dapat meninjaunya sendiri
- Menaikkan TypeScript ke v6 (diperlukan oleh CLI dan schematic v12), dan menaikkan `engines.node` di `package.json` ke `>=20.19.0` jika mendeklarasikan batas bawah yang lebih rendah
- Memigrasikan `nest-cli.json` dari opsi `webpack` / `webpackConfigPath` yang sudah usang ke `--builder rspack`, sekaligus memperbarui skrip `package.json` yang sesuai
- Mengganti nama opsi GraphQL `playground` menjadi `graphiql`, mengalihkan subscription dari `subscriptions-transport-ws` ke `graphql-ws`, dan menukar package yang sesuai
- Mengganti package `nats` lama dengan `@nats-io/transport-node` / `@nats-io/nats-core` dan menulis ulang import `nats`
- Memindahkan pengaturan `@nestjs/config` yang spesifik pada library ke bawah `validationOptions.libraryOptions` dan menaikkan Joi ke v18 (rilis pertama yang mengimplementasikan Standard Schema)
- Menaikkan Jest ke v30 (serta `@types/jest` / `ts-jest` ke rilis yang sesuai) jika ada, dan memperingatkan bahwa Jest hanya dapat melakukan `require()` terhadap package v12 yang khusus ESM pada Node.js v24.9+
- Secara opsional menginstal dan menghubungkan [`@nestjs/observe`](/observability/overview). Perintah akan meminta konfirmasi kecuali Anda menyertakan `--observe` atau `--no-observe`
- Memeriksa `tsconfig.json` dan `tsconfig.build.json` untuk pengaturan yang tidak lagi didukung oleh TypeScript 6 atau package khusus ESM, seperti `moduleResolution` lama atau `rootDir` yang tidak ada
- Memindai kode sumber Anda dan mencetak catatan mengenai perilaku yang berubah tetapi tidak dapat dimigrasikan secara otomatis, seperti urutan lifecycle hook, signature pipe yang diperhalus, dan parameter structured logging

Perintah ini diakhiri dengan menginstal dependensi yang telah diperbarui (kecuali `--skip-install` disertakan) dan mencetak laporan tentang semua hal yang diubah, diperingatkan, dan dibiarkan untuk Anda tangani.

> warning **Peringatan** `nest upgrade` hanya menaikkan dependensi `@nestjs/cli` **lokal**. Perbarui CLI yang terinstal secara global sendiri dengan `npm i -g @nestjs/cli@latest`, dan lakukan **sebelum** menjalankan pemutakhiran, karena perintah ini sendiri disertakan bersama CLI.

> info **Petunjuk** Perintah ini sengaja tidak memigrasikan proyek Anda ke ESM, Vitest, atau oxlint. Itu adalah default untuk proyek v12 yang baru dibuat, tetapi proyek yang sudah ada dapat mengadopsinya sesuai jadwal masing-masing. Lihat [panduan migrasi](/migration-guide) untuk gambaran lengkapnya.

##### Opsi

| Opsi                          | Deskripsi                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `--dry-run`                     | Laporkan perubahan yang akan dilakukan tanpa mengubah sistem berkas.<br/> Alias: `-d`                          |
| `--skip-install`                | Lewati instalasi package.<br/> Alias: `-s`                                                                       |
| `--observe` / `--no-observe`    | Siapkan `@nestjs/observe`, atau lewati penyiapannya, tanpa diminta konfirmasi. Hilangkan keduanya agar diminta konfirmasi di terminal interaktif (default konfirmasi adalah tidak). Tanpa terminal, atau saat `CI` diatur, Observe tidak disiapkan. |
| `--tag [tag]`                   | Gunakan dist-tag npm (mis., `next`) alih-alih rentang versi default.<br/> Alias: `-t`                        |
| `--collection [collectionName]` | Koleksi schematics yang akan digunakan. Berikan nama package dari package npm yang terinstal yang berisi schematic tersebut.<br/> Alias: `-c` |

#### nest deploy

Melakukan deploy aplikasi Anda ke cloud, didukung oleh [Mau](https://mau.nestjs.com/).

```bash
$ nest deploy [mau-options]
```

##### Deskripsi

`nest deploy` adalah wrapper tipis di atas Mau CLI. Perintah ini menemukan biner Mau dan meneruskan setiap argumen yang Anda berikan ke `mau deploy`, sehingga opsi apa pun yang didukung Mau dapat berfungsi di sini tanpa perubahan.

Jika Mau belum terinstal di proyek Anda, perintah ini menawarkan untuk menambahkan `@nestjs/mau` sebagai dev dependency lalu melanjutkan. Dalam lingkungan non-interaktif (mis., CI), perintah ini gagal alih-alih meminta konfirmasi, jadi instal Mau secara eksplisit terlebih dahulu:

```bash
$ npm install --save-dev @nestjs/mau
```

Setelah Mau berjalan, Mau mengambil alih terminal sehingga output dan prompt-nya langsung tampil kepada Anda. Lihat [bab Deployment](/deployment#deployment-mudah-dengan-mau) untuk mengetahui fungsi Mau dan cara mengonfigurasinya.

#### nest info

Menampilkan informasi tentang package Nest yang terinstal serta informasi sistem lain yang berguna. Contohnya:

```bash
$ nest info
```

```bash
 _   _             _      ___  _____  _____  _     _____
| \ | |           | |    |_  |/  ___|/  __ \| |   |_   _|
|  \| |  ___  ___ | |_     | |\ `--. | /  \/| |     | |
| . ` | / _ \/ __|| __|    | | `--. \| |    | |     | |
| |\  ||  __/\__ \| |_ /\__/ //\__/ /| \__/\| |_____| |_
\_| \_/ \___||___/ \__|\____/ \____/  \____/\_____/\___/

[System Information]
OS Version     : macOS Sequoia 24.6.0
NodeJS Version : v22.12.0
NPM Version    : 10.9.0

[Nest CLI]
Nest CLI Version : 12.0.3

[Nest Platform Information]
platform-express version : 12.0.4
schematics version       : 12.0.4
testing version          : 12.0.4
common version           : 12.0.4
core version             : 12.0.4
cli version              : 12.0.3
```
