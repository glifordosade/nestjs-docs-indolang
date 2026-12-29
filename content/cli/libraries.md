### Library

Banyak aplikasi perlu menyelesaikan masalah umum yang sama, atau menggunakan kembali komponen modular dalam beberapa konteks. Nest menawarkan beberapa cara untuk menangani hal ini. Masing-masing bekerja pada tingkat yang berbeda dan membantu memenuhi tujuan arsitektural serta organisasional yang berbeda pula.

[Module](/modules) Nest menyediakan konteks eksekusi yang memungkinkan komponen dibagikan dalam satu aplikasi. Anda juga dapat mengemas module dengan [npm](https://npmjs.com) untuk membuat library yang dapat digunakan kembali sehingga berbagai proyek dapat memasangnya. Ini adalah cara yang efektif untuk mendistribusikan library yang dapat dikonfigurasi dan digunakan kembali ke organisasi yang tidak terhubung erat atau tidak terafiliasi (misalnya, dengan mendistribusikan dan memasang library pihak ketiga).

Untuk berbagi kode di dalam kelompok yang terorganisasi erat (misalnya, di dalam batas perusahaan atau proyek), pendekatan yang lebih ringan dapat berguna. Monorepo muncul untuk memungkinkan hal tersebut, dan di dalam monorepo, sebuah **library** menyediakan cara yang ringan untuk berbagi kode. Di dalam monorepo Nest, library memudahkan perakitan aplikasi yang berbagi komponen. Hal ini juga mendorong Anda untuk memecah aplikasi monolitik, dan memfokuskan pengembangan pada pembangunan serta penyusunan komponen modular.

#### Library Nest

Library Nest adalah proyek Nest yang, berbeda dengan aplikasi, tidak dapat berjalan sendiri. Sebuah library harus diimpor ke dalam aplikasi penampung agar kodenya dapat dieksekusi. Dukungan bawaan untuk library yang dijelaskan pada bagian ini hanya tersedia untuk **monorepo** (proyek mode standar dapat mencapai fungsionalitas serupa menggunakan package npm).

Sebagai contoh, sebuah organisasi dapat mengembangkan `AuthModule` yang mengelola autentikasi dengan menerapkan kebijakan perusahaan yang mengatur semua aplikasi internal. Daripada membangun module tersebut secara terpisah untuk setiap aplikasi, atau mengemas kodenya dengan npm dan mengharuskan setiap proyek memasangnya, sebuah monorepo dapat mendefinisikan module tersebut sebagai library. Dengan pengaturan seperti ini, semua konsumen module library langsung melihat versi `AuthModule` terbaru segera setelah perubahan di-commit. Hal ini dapat sangat membantu mengoordinasikan pengembangan dan perakitan komponen, serta menyederhanakan pengujian end-to-end.

#### Membuat library

Fungsionalitas apa pun yang cocok untuk digunakan kembali merupakan kandidat untuk dijadikan library. Memutuskan apa yang harus menjadi library dan apa yang harus menjadi bagian dari aplikasi adalah keputusan desain arsitektural. Membuat library melibatkan lebih dari sekadar menyalin kode dari aplikasi yang ada ke dalamnya: kode library harus dipisahkan (decoupled) dari aplikasi. Hal ini mungkin memerlukan waktu **lebih banyak** di awal dan memaksa keputusan desain yang tidak akan Anda hadapi dengan kode yang terikat erat. Upaya tersebut terbayar ketika library memungkinkan Anda merakit beberapa aplikasi dengan lebih cepat.

Untuk membuat library, jalankan perintah berikut:

```bash
$ nest g library my-library
```

Saat Anda menjalankan perintah tersebut, schematic `library` meminta Anda memasukkan prefix (juga dikenal sebagai alias) untuk library:

```bash
What prefix would you like to use for the library (default: @app or 'defaultLibraryPrefix' setting value)?
```

Prefix default-nya adalah `@app`, kecuali file `nest-cli.json` Anda menetapkan property `defaultLibraryPrefix`.

Perintah ini membuat proyek baru bernama `my-library` di workspace Anda. Seperti proyek bertipe aplikasi, proyek bertipe library dihasilkan ke dalam folder bernama oleh sebuah schematic. Library berada di dalam folder `libs` pada root monorepo. Nest membuat folder `libs` saat Anda membuat library pertama.

File yang dihasilkan untuk sebuah library sedikit berbeda dari file yang dihasilkan untuk sebuah aplikasi. Berikut isi folder `libs` setelah menjalankan perintah di atas:

<div class="file-tree">
  <div class="item">libs</div>
  <div class="children">
    <div class="item">my-library</div>
    <div class="children">
      <div class="item">src</div>
      <div class="children">
        <div class="item">index.ts</div>
        <div class="item">my-library.module.ts</div>
        <div class="item">my-library.service.ts</div>
      </div>
      <div class="item">tsconfig.lib.json</div>
    </div>
  </div>
</div>

File `nest-cli.json` kini memiliki entri baru untuk library tersebut di bawah kunci `"projects"`:

```javascript
...
{
    "my-library": {
      "type": "library",
      "root": "libs/my-library",
      "entryFile": "index",
      "sourceRoot": "libs/my-library/src",
      "compilerOptions": {
        "tsConfigPath": "libs/my-library/tsconfig.lib.json"
      }
}
...
```

Ada dua perbedaan metadata `nest-cli.json` antara library dan aplikasi:

- property `"type"` ditetapkan ke `"library"` alih-alih `"application"`
- property `"entryFile"` ditetapkan ke `"index"` alih-alih `"main"`

Perbedaan ini memberi tahu proses build untuk menangani library dengan tepat. Misalnya, sebuah library mengekspor fungsionalitasnya melalui file `index.js`.

Seperti proyek bertipe aplikasi, setiap library memiliki file `tsconfig.lib.json` sendiri yang mewarisi file `tsconfig.json` root (di seluruh monorepo). Anda dapat memodifikasi file ini untuk menyediakan opsi compiler khusus library.

Untuk melakukan build library, jalankan:

```bash
$ nest build my-library
```

#### Menggunakan library

Dengan file konfigurasi yang telah dihasilkan, menggunakan library menjadi mudah. Misalkan Anda ingin menggunakan `MyLibraryService` dari library `my-library` di dalam aplikasi `my-project`.

Menggunakan module library sama seperti menggunakan module Nest lainnya. Monorepo mengelola path sehingga pengimporan library dan pembuatan build berjalan transparan. Untuk menggunakan `MyLibraryService`, impor module yang mendeklarasikannya. Ubah `my-project/src/app.module.ts` sebagai berikut untuk mengimpor `MyLibraryModule`:

```typescript
import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { MyLibraryModule } from '@app/my-library';

@Module({
  imports: [MyLibraryModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

Pernyataan `import` di atas menggunakan alias path `@app`, yang merupakan `prefix` yang kita berikan pada perintah `nest g library`. Nest menerapkannya melalui pemetaan path tsconfig. Saat Anda menambahkan library, Nest memperbarui kunci `"paths"` pada file `tsconfig.json` global (monorepo) seperti ini:

```javascript
"paths": {
    "@app/my-library": [
        "./libs/my-library/src"
    ],
    "@app/my-library/*": [
        "./libs/my-library/src/*"
    ]
}
```

Pada proyek ESM, entri pertama mengarah ke file entri library (`./libs/my-library/src/index.ts`).

> warning **Peringatan** Pemetaan `paths` hanya dipahami oleh compiler TypeScript. Test runner menyelesaikan module secara mandiri. Jika Anda menjalankan pengujian end-to-end aplikasi dengan Jest, cerminkan setiap alias pada opsi `moduleNameMapper` konfigurasi Jest e2e aplikasi tersebut, misalnya: `"moduleNameMapper": {{ '{' }} "^@app/my-library(|/.*)$": "<rootDir>/../../libs/my-library/src/$1" {{ '}' }}`. Jika tidak, impor melalui alias akan gagal saat runtime pengujian meskipun proyek berhasil dikompilasi.

Bersama-sama, fitur monorepo dan library memudahkan Anda menyertakan module library ke dalam aplikasi.

Mekanisme yang sama memungkinkan Anda melakukan build dan deploy aplikasi yang menyusun berbagai library. Setelah Anda mengimpor `MyLibraryModule`, `nest build` menangani resolusi module secara otomatis dan melakukan bundle pada aplikasi, beserta semua dependensi library, untuk proses deploy. Compiler default untuk monorepo adalah **Rspack**, sehingga keluarannya berupa satu file yang membundel seluruh JavaScript hasil transpilasi. Anda dapat beralih ke `tsc` seperti yang dijelaskan pada [Opsi compiler global](/cli/monorepo#global-compiler-options).
