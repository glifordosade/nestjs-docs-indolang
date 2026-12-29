### Kesalahan umum

Saat mempelajari dan bekerja dengan NestJS, Anda mungkin menemui kesalahan-kesalahan yang dijelaskan di halaman ini.

#### Kesalahan "Cannot resolve dependency"

> info **Petunjuk** [NestJS Devtools](/devtools/overview#melakukan-debugging-error-cannot-resolve-dependency) dapat membantu Anda mengatasi kesalahan "Cannot resolve dependency".

Pesan kesalahan yang paling umum menyatakan bahwa Nest tidak dapat me-resolve dependency dari sebuah provider. Pesan tersebut biasanya terlihat seperti ini:

```bash
Nest can't resolve dependencies of the <provider> (?). Please make sure that the argument <unknown_token> at index [<index>] is available in the <module> module.

Potential solutions:
- Is <module> a valid NestJS module?
- If <unknown_token> is a provider, is it part of the current <module>?
- If <unknown_token> is exported from a separate @Module, is that module imported within <module>?
  @Module({
    imports: [ /* the Module containing <unknown_token> */ ]
  })

For more common dependency resolution issues, see: https://docs.nestjs.com/faq/common-errors
```

Penyebab paling umum adalah `<unknown_token>` tidak tersedia di dalam `<module>`: token tersebut tidak terdaftar di array `providers` milik module tersebut dan juga tidak diekspor oleh salah satu module di array `imports`-nya. Pastikan provider sudah didaftarkan dan mengikuti [praktik standar provider NestJS](/fundamentals/custom-providers#di-fundamentals).

Kesalahan umum lainnya adalah menempatkan provider di dalam array `imports` milik sebuah module. Jika class tersebut dihiasi dengan `@Injectable()`, Nest mendeteksi hal ini saat startup dan melempar kesalahan yang menyatakan bahwa class tersebut tidak dapat muncul di array "imports"; pindahkan ke array `providers` sebagai gantinya.

Ketika Anda menemui kesalahan ini, buka module yang disebutkan dalam pesan kesalahan dan periksa `providers`-nya. Untuk setiap provider di array `providers`, pastikan module memiliki akses ke semua dependency-nya. Provider sering kali terduplikasi di module fitur dan root module, yang membuat Nest mencoba membuat instance provider tersebut dua kali. Dalam sebagian besar kasus, Anda harus menghapus duplikat tersebut dan menambahkan module yang berisi `<provider>` ke array `imports` milik root module sebagai gantinya.

Pastikan juga Anda tidak meng-inject provider ke dalam dirinya sendiri: self-injection tidak diperbolehkan di NestJS. Ketika hal ini terjadi, `<unknown_token>` biasanya sama dengan `<provider>`.

Jika dependency pada indeks yang dilaporkan bernilai `undefined` atau `Object` saat runtime, pesan kesalahan menghilangkan nama token, merujuk ke module **saat ini**, dan mencantumkan serangkaian solusi potensial yang berbeda:

```bash
Nest can't resolve dependencies of the <provider> (?). Please make sure that the argument at index [<index>] is available in the current module.

Potential solutions:
- The dependency at index [<index>] appears to be undefined at runtime
- This commonly occurs when using 'import type' instead of 'import' for injectable classes
...
```

Hal ini biasanya memiliki salah satu penyebab berikut:

1. **Import file melingkar (circular file import).** Berbeda dengan [circular dependency](/faq/common-errors#circular-dependency-error) yang dijelaskan di bawah, para provider tidak saling bergantung di constructor mereka; dua file akhirnya saling mengimpor satu sama lain. Misalnya, sebuah file module mendeklarasikan sebuah token dan mengimpor sebuah provider, lalu provider tersebut mengimpor konstanta token itu dari file module. Jika Anda menggunakan barrel file, pastikan barrel import Anda tidak menciptakan circular import seperti itu.
2. **Meng-inject berdasarkan type atau interface.** Type dan interface tidak ada saat runtime, sehingga Nest tidak dapat menggunakannya sebagai token injeksi. Inject referensi class sebagai gantinya, atau gunakan custom token dengan decorator `@Inject()` (lihat [custom provider](/fundamentals/custom-providers)).
3. **Import khusus tipe (type-only import).** Untuk provider berbasis class, impor class konkretnya alih-alih hanya tipe-nya dengan sintaks [`import type ...`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-8.html#type-only-imports-and-export).

<app-banner-observe></app-banner-observe>

Pada **pengaturan monorepo**, Anda mungkin melihat kesalahan yang sama untuk provider inti `ModuleRef` sebagai `<unknown_token>`:

```bash
Nest can't resolve dependencies of the <provider> (?).
Please make sure that the argument ModuleRef at index [<index>] is available in the <module> module.
...
```

Hal ini biasanya terjadi ketika proyek Anda memuat dua salinan package `@nestjs/core`, seperti ini:

```text
.
├── package.json
├── apps
│   └── api
│       └── node_modules
│           └── @nestjs/bull
│               └── node_modules
│                   └── @nestjs/core
└── node_modules
    ├── (other packages)
    └── @nestjs/core
```

Solusi:

- Untuk workspace **Yarn**, gunakan [fitur nohoist](https://classic.yarnpkg.com/blog/2018/02/15/nohoist) untuk mencegah hoisting package `@nestjs/core`.
- Untuk workspace **pnpm**, deklarasikan `@nestjs/core` sebagai peer dependency di module Anda yang lain, dan atur `"dependenciesMeta": {{ '{' }}"other-module-name": {{ '{' }}"injected": true &#125;&#125;` di package.json milik aplikasi yang mengimpor module tersebut. Lihat [dependenciesMeta.injected](https://pnpm.io/package_json#dependenciesmetainjected) di dokumentasi pnpm.

#### Kesalahan "Circular dependency"

Terkadang, Anda akan merasa sulit menghindari [circular dependency](/fundamentals/circular-dependency) di aplikasi Anda, dan Anda perlu membantu Nest me-resolve-nya. Kesalahan yang disebabkan oleh circular dependency terlihat seperti ini:

```bash
Nest cannot create the <module> instance.
The module at index [<index>] of the <module> "imports" array is undefined.

Potential causes:
- A circular dependency between modules. Use forwardRef() to avoid it. Read more: https://docs.nestjs.com/fundamentals/circular-dependency
- The module at index [<index>] is of type "undefined". Check your import statements and the type of the module.

Scope [<module_import_chain>]
# example chain AppModule -> FooModule
```

Circular dependency dapat muncul dari provider yang saling bergantung satu sama lain, atau dari file TypeScript yang saling bergantung untuk konstanta (misalnya, file module mengekspor konstanta yang diimpor oleh file service). Pada kasus terakhir, pindahkan konstanta ke file terpisah. Pada kasus pertama, ikuti panduan [circular dependency](/fundamentals/circular-dependency) dan pastikan baik module **maupun** provider dibungkus dengan `forwardRef()`.

#### Melakukan debug kesalahan dependency

Selain memverifikasi dependency secara manual, Anda dapat mengatur variabel lingkungan `NEST_DEBUG` ke string tidak kosong mana pun untuk mendapatkan logging tambahan saat Nest me-resolve dependency aplikasi.

<figure><img src="/assets/injector_logs.png" /></figure>

Pada gambar di atas, string berwarna kuning adalah class host dari dependency yang sedang di-inject, string berwarna biru adalah nama (atau token injeksi) dari dependency yang di-inject, dan string berwarna ungu adalah module tempat Nest mencari dependency tersebut. Dengan output ini, Anda biasanya dapat melacak resolusi dependency dan mengetahui mengapa injeksi gagal.

#### "File change detected" berulang tanpa henti

Pengguna Windows pada TypeScript 4.9 atau yang lebih baru mungkin mengalami masalah ini. Saat Anda menjalankan aplikasi dalam mode watch (misalnya, `npm run start:dev`), Anda melihat perulangan pesan log berikut tanpa henti:

```bash
XX:XX:XX AM - File change detected. Starting incremental compilation...
XX:XX:XX AM - Found 0 errors. Watching for file changes.
```

Saat Anda memulai aplikasi dalam mode watch dengan Nest CLI, CLI menjalankan compiler TypeScript dalam mode watch (setara dengan `tsc --watch`). TypeScript 4.9 memperkenalkan [strategi baru](https://devblogs.microsoft.com/typescript/announcing-typescript-4-9/#file-watching-now-uses-file-system-events) untuk mendeteksi perubahan file, yang kemungkinan menjadi penyebab masalah ini.
Untuk memperbaikinya, tambahkan pengaturan berikut ke file `tsconfig.json` Anda, setelah opsi `"compilerOptions"`:

```json
  "watchOptions": {
    "watchFile": "fixedPollingInterval"
  }
```

Hal ini memberi tahu TypeScript untuk melakukan polling terhadap perubahan file alih-alih menggunakan event sistem file (default sejak 4.9), yang dapat menyebabkan masalah di beberapa mesin.
Untuk mempelajari lebih lanjut, lihat [opsi `watchFile`](https://www.typescriptlang.org/tsconfig#watch-watchFile) di dokumentasi TypeScript.
