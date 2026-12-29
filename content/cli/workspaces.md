### Workspaces

Nest memiliki dua mode untuk mengorganisasi kode:

- **standard mode**: cocok untuk aplikasi individual yang berfokus pada satu proyek yang memiliki dependensi dan pengaturannya sendiri serta tidak perlu dioptimalkan untuk berbagi module atau build yang kompleks. Ini adalah mode default.
- **monorepo mode**: memperlakukan artefak kode sebagai bagian dari **monorepo** yang ringan, dan mungkin lebih sesuai untuk tim pengembang dan/atau lingkungan multi-proyek. Mode ini mengotomatisasi sebagian proses build agar memudahkan pembuatan dan penyusunan komponen modular. Mode ini mendorong penggunaan ulang kode, memudahkan pengujian integrasi, memudahkan berbagi artefak tingkat proyek seperti aturan lint dan kebijakan konfigurasi lainnya, serta lebih mudah digunakan dibandingkan alternatif seperti Git submodule. Monorepo mode menggunakan konsep **workspace**, yang direpresentasikan di dalam file `nest-cli.json`, untuk mengoordinasikan hubungan antarkomponen di dalam monorepo.

Hampir semua fitur Nest tidak bergantung pada mode organisasi kode Anda. **Satu-satunya** pengaruh dari pilihan ini adalah bagaimana proyek Anda disusun dan bagaimana artefak build dihasilkan. Semua fungsionalitas lainnya, mulai dari CLI, module inti, hingga module tambahan, bekerja dengan cara yang sama di kedua mode tersebut.

Anda juga dapat beralih dari **standard mode** ke **monorepo mode** kapan saja, sehingga Anda dapat menunda keputusan ini hingga manfaat dari salah satu pendekatan menjadi lebih jelas.

#### Standard mode

Saat Anda menjalankan `nest new`, Nest membuat **proyek** baru menggunakan schematic bawaan. Nest melakukan hal berikut:

1. Membuat folder baru yang diberi nama sesuai argumen `name` yang Anda teruskan ke `nest new`.
2. Mengisi folder tersebut dengan file default dari aplikasi Nest minimal. Anda dapat memeriksa file-file tersebut di repositori [typescript-starter](https://github.com/nestjs/typescript-starter).
3. Menambahkan file seperti `nest-cli.json`, `package.json`, dan `tsconfig.json` yang mengonfigurasi perkakas untuk mengompilasi, menguji, dan menjalankan aplikasi Anda.

Dari sana, Anda dapat memodifikasi file starter, menambahkan komponen dan dependensi baru (misalnya, `npm install`), serta mengembangkan aplikasi Anda sebagaimana dijelaskan di bagian lain dokumentasi ini.

#### Monorepo mode

Untuk mengaktifkan monorepo mode, mulailah dengan struktur _standard mode_ lalu tambahkan **proyek**. Sebuah proyek dapat berupa **aplikasi** lengkap (yang Anda tambahkan ke workspace dengan `nest generate app`) atau **library** (yang Anda tambahkan dengan `nest generate library`). Kita akan membahas jenis-jenis proyek ini di bawah. Poin kuncinya untuk saat ini adalah bahwa **tindakan menambahkan proyek** ke struktur standard mode yang ada akan **mengonversinya** menjadi monorepo mode. Mari kita lihat sebuah contoh.

Jika kita menjalankan:

```bash
$ nest new my-project
```

kita mendapatkan struktur _standard mode_ dengan folder dan file berikut:

<div class="file-tree">
  <div class="item">node_modules</div>
  <div class="item">src</div>
  <div class="children">
    <div class="item">app.controller.ts</div>
    <div class="item">app.module.ts</div>
    <div class="item">app.service.ts</div>
    <div class="item">main.ts</div>
  </div>
  <div class="item">nest-cli.json</div>
  <div class="item">package.json</div>
  <div class="item">tsconfig.json</div>
  <div class="item">lint config</div>
</div>

Kita dapat mengonversinya ke struktur monorepo mode sebagai berikut:

```bash
$ cd my-project
$ nest generate app my-app
```

Pada tahap ini, `nest` mengonversi struktur yang ada menjadi struktur **monorepo mode**, yang menghasilkan beberapa perubahan penting. Struktur foldernya sekarang terlihat seperti ini:

<div class="file-tree">
  <div class="item">apps</div>
    <div class="children">
      <div class="item">my-app</div>
      <div class="children">
        <div class="item">src</div>
        <div class="children">
          <div class="item">my-app.controller.ts</div>
          <div class="item">my-app.module.ts</div>
          <div class="item">my-app.service.ts</div>
          <div class="item">main.ts</div>
        </div>
        <div class="item">tsconfig.app.json</div>
      </div>
      <div class="item">my-project</div>
      <div class="children">
        <div class="item">src</div>
        <div class="children">
          <div class="item">app.controller.ts</div>
          <div class="item">app.module.ts</div>
          <div class="item">app.service.ts</div>
          <div class="item">main.ts</div>
        </div>
        <div class="item">tsconfig.app.json</div>
      </div>
    </div>
  <div class="item">nest-cli.json</div>
  <div class="item">package.json</div>
  <div class="item">tsconfig.json</div>
  <div class="item">lint config</div>
</div>

Schematic `generate app` telah menata ulang kode: schematic tersebut memindahkan setiap proyek **aplikasi** ke bawah folder `apps` dan menambahkan file `tsconfig.app.json` khusus proyek ke folder root setiap proyek. Aplikasi asli `my-project` kita telah menjadi **default project** untuk monorepo tersebut, dan sekarang sejajar dengan `my-app` yang baru ditambahkan, di bawah folder `apps`. Kita akan membahas default project di bawah.

> error **Peringatan** Mengonversi struktur standard mode ke monorepo hanya berfungsi untuk proyek yang mengikuti struktur proyek kanonis Nest. Selama konversi, schematic memindahkan folder `src` dan `test` milik proyek ke dalam folder proyek di bawah folder root `apps`. Jika proyek tidak menggunakan struktur ini, konversi akan gagal atau menghasilkan hasil yang tidak dapat diandalkan.

#### Proyek workspace

Sebuah monorepo menggunakan konsep workspace untuk mengelola anggotanya. Workspace terdiri atas **proyek**. Sebuah proyek dapat berupa salah satu dari berikut:

- **aplikasi**: aplikasi Nest lengkap, termasuk file `main.ts` yang melakukan bootstrap terhadapnya. Di luar pertimbangan kompilasi dan build, proyek bertipe aplikasi di dalam workspace secara fungsional identik dengan aplikasi dalam struktur _standard mode_.
- **library**: package berisi fitur-fitur serbaguna (module, provider, controller, dll.) yang dapat digunakan oleh proyek lain. Library tidak dapat dijalankan sendiri dan tidak memiliki file `main.ts`. Lihat [Libraries](/cli/libraries) untuk detailnya.

Setiap workspace memiliki **default project**, yang seharusnya berupa proyek bertipe aplikasi. Proyek ini didefinisikan oleh property tingkat atas `"root"` di dalam file `nest-cli.json`, yang mengarah ke root dari default project (lihat [Property CLI](/cli/monorepo#cli-properties) di bawah). Biasanya, ini adalah aplikasi **standard mode** yang Anda mulai sejak awal dan kemudian Anda konversi menjadi monorepo menggunakan `nest generate app`. Dalam kasus tersebut, property ini terisi secara otomatis.

Perintah `nest` seperti `nest build` dan `nest start` menggunakan default project saat Anda tidak menyertakan nama proyek.

Sebagai contoh, pada struktur monorepo di atas, menjalankan

```bash
$ nest start
```

akan menjalankan aplikasi `my-project`. Untuk menjalankan `my-app`, jalankan:

```bash
$ nest start my-app
```

#### Aplikasi

Proyek bertipe aplikasi, yang secara informal disebut "aplikasi", adalah aplikasi Nest lengkap yang dapat Anda jalankan dan deploy. Anda membuatnya dengan `nest generate app`.

Perintah ini menghasilkan kerangka proyek, termasuk folder standar `src` dan `test` dari [typescript starter](https://github.com/nestjs/typescript-starter). Tidak seperti di standard mode, proyek aplikasi dalam monorepo tidak memiliki file dependensi package (`package.json`) dan tidak memiliki artefak konfigurasi proyek lain, seperti `.prettierrc` atau file konfigurasi lint. Sebagai gantinya, proyek tersebut menggunakan dependensi dan file konfigurasi tingkat monorepo.

Namun, schematic tetap menghasilkan file `tsconfig.app.json` khusus proyek di folder root proyek. File ini mengatur opsi build yang sesuai, termasuk folder keluaran kompilasi. File ini mewarisi file `tsconfig.json` tingkat atas (monorepo), sehingga Anda dapat mengelola pengaturan global di seluruh monorepo dan menimpanya di tingkat proyek bila diperlukan.

#### Library

Proyek bertipe library, atau cukup disebut "library", adalah package berisi komponen Nest yang harus disusun ke dalam aplikasi agar dapat dijalankan. Anda membuatnya dengan `nest generate library`. Menentukan apa yang seharusnya berada di dalam library adalah keputusan desain arsitektural. Kita membahas library secara mendalam pada bab [Libraries](/cli/libraries).

#### Property CLI

Nest menyimpan metadata yang diperlukan untuk mengorganisasi, membangun, dan men-deploy proyek standard maupun monorepo di dalam file `nest-cli.json`. Nest memperbarui file ini secara otomatis saat Anda menambahkan proyek, sehingga Anda biasanya tidak perlu mengeditnya. Namun, Anda mungkin ingin mengubah beberapa pengaturan secara manual, sehingga memahami struktur file ini akan sangat membantu.

Setelah langkah-langkah di atas, file `nest-cli.json` terlihat seperti ini:

```javascript
{
  "$schema": "https://json.schemastore.org/nest-cli",
  "collection": "@nestjs/schematics",
  "sourceRoot": "apps/my-project/src",
  "compilerOptions": {
    "deleteOutDir": true,
    "builder": "rspack",
    "tsConfigPath": "apps/my-project/tsconfig.app.json"
  },
  "monorepo": true,
  "root": "apps/my-project",
  "projects": {
    "my-app": {
      "type": "application",
      "root": "apps/my-app",
      "entryFile": "main",
      "sourceRoot": "apps/my-app/src",
      "compilerOptions": {
        "tsConfigPath": "apps/my-app/tsconfig.app.json"
      }
    },
    "my-project": {
      "type": "application",
      "root": "apps/my-project",
      "entryFile": "main",
      "sourceRoot": "apps/my-project/src",
      "compilerOptions": {
        "tsConfigPath": "apps/my-project/tsconfig.app.json"
      }
    }
  }
}
```

File ini dibagi menjadi beberapa bagian:

- bagian global dengan property tingkat atas yang mengontrol pengaturan standard dan tingkat monorepo
- property tingkat atas (`"projects"`) yang berisi metadata tentang setiap proyek. Bagian ini hanya ada pada struktur monorepo mode.

Property tingkat atasnya adalah sebagai berikut:

- `"collection"`: mengarah ke koleksi schematic yang digunakan untuk membuat komponen; secara umum Anda tidak boleh mengubah nilai ini
- `"sourceRoot"`: mengarah ke root kode sumber untuk satu proyek pada struktur standard mode, atau _default project_ pada struktur monorepo mode
- `"compilerOptions"`: peta (map) dengan key yang menentukan opsi compiler dan value yang menentukan pengaturan opsi tersebut; lihat detail di bawah
- `"generateOptions"`: peta (map) dengan key yang menentukan opsi generate global dan value yang menentukan pengaturan opsi tersebut; lihat detail di bawah
- `"monorepo"`: (hanya monorepo) selalu `true` untuk struktur monorepo mode
- `"root"`: (hanya monorepo) mengarah ke root proyek dari _default project_

#### Opsi compiler global

Property-property ini menentukan compiler yang digunakan, serta opsi yang memengaruhi **setiap** langkah kompilasi, baik saat dijalankan sebagai bagian dari `nest build` maupun `nest start`, dan compiler mana pun yang Anda gunakan (`tsc`, `swc`, atau Rspack).

| Nama Property       | Tipe Nilai Property | Deskripsi                                                                                                                                                                                                                                                                 |
| ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webpack`           | boolean             | Flag legacy yang sudah deprecated untuk kompilasi berbasis webpack. Gunakan `builder` sebagai gantinya. |
| `tsConfigPath`      | string              | (**khusus monorepo**) Mengarah ke file yang berisi pengaturan `tsconfig.json` yang akan digunakan ketika `nest build` atau `nest start` dipanggil tanpa opsi `project` (misalnya, ketika proyek default di-build atau dijalankan).                                          |
| `webpackConfigPath` | string              | Path legacy yang sudah deprecated untuk opsi webpack. Gunakan `builder.options.configPath` sebagai gantinya.                                                                                                                                                              |
| `deleteOutDir`      | boolean             | Jika `true`, compiler terlebih dahulu menghapus direktori output kompilasi (sebagaimana dikonfigurasi di `tsconfig.json`; default-nya adalah `./dist`) setiap kali dijalankan.                                                                                            |
| `assets`            | array               | Mengaktifkan distribusi otomatis aset non-TypeScript setiap kali langkah kompilasi dimulai (aset **tidak** didistribusikan pada kompilasi inkremental dalam mode `--watch`). Lihat di bawah untuk detailnya.                                                              |
| `watchAssets`       | boolean             | Jika `true`, berjalan dalam mode watch, memantau **semua** aset non-TypeScript. (Untuk kontrol yang lebih terperinci atas aset mana yang dipantau, lihat bagian [Aset](/cli/monorepo#assets) di bawah.)                                                                   |
| `manualRestart`     | boolean             | Jika `true`, mengaktifkan pintasan `rs` untuk memulai ulang server secara manual. Default-nya adalah `false`.                                                                                                                                                             |
| `builder`           | string/object       | Builder yang digunakan CLI untuk mengompilasi proyek (`tsc`, `swc`, atau `rspack`). Untuk menyesuaikan perilaku builder, teruskan objek dengan dua atribut: `type` (`tsc`, `swc`, atau `rspack`) dan `options`.                                                           |
| `typeCheck`         | boolean             | Jika `true`, mengaktifkan pemeriksaan tipe (type checking) untuk proyek berbasis SWC (ketika `builder` adalah `swc`). Default-nya adalah `false`.                                                                                                                         |
| `emitDeclarations`  | boolean             | Jika `true`, menghasilkan file deklarasi (`.d.ts`) saat menggunakan builder SWC. Default-nya adalah `false`.                                                                                                                                                              |
| `bundleDependencies` | boolean/object    | Jika `true`, builder Rspack membundel dependensi dari `node_modules` ke dalam output, kecuali module bawaan Node.js, package dengan native addon, dan `swagger-ui-dist` (file-filenya dibaca dari disk saat runtime). Dependensi tersebut tetap eksternal dan disematkan (pinned) di dalam `package.json` yang dihasilkan di sebelah bundle, sehingga menjalankan `npm install --omit=dev` di direktori output hanya menginstal dependensi tersebut. Untuk menjaga lebih banyak package tetap eksternal, teruskan objek sebagai gantinya: `{{ '{' }} "exclude": ["typeorm"] {{ '}' }}`. Tidak berpengaruh pada builder lain. Default-nya adalah `false`. |
| `includeLibraryAssets` | array            | (**khusus monorepo**) Daftar nama proyek library yang asetnya juga harus disalin saat mem-build aplikasi ini.                                                                                                                                                             |

> warning **Peringatan** Dalam mode monorepo, `compilerOptions` milik sebuah proyek tidak digabungkan dengan `compilerOptions` tingkat atas. Misalnya, array `assets` tingkat proyek menggantikan array `assets` tingkat atas alih-alih menambahkannya. Untuk turut menyalin aset sebuah library saat mem-build aplikasi, cantumkan library tersebut di `includeLibraryAssets`.

#### Opsi generate global

Property-property ini menentukan opsi default untuk perintah `nest generate`.

| Nama Property | Tipe Nilai Property | Deskripsi                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spec`        | boolean _atau_ object | Jika nilainya berupa boolean, `true` mengaktifkan pembuatan `spec` secara default dan `false` menonaktifkannya. Flag yang diteruskan pada baris perintah menimpa pengaturan ini, begitu pula pengaturan `generateOptions` khusus proyek (lihat di bawah). Jika nilainya berupa objek, setiap kunci adalah nama schematic, dan nilai boolean-nya mengaktifkan atau menonaktifkan pembuatan spec default untuk schematic tersebut.                 |
| `flat`        | boolean             | Jika `true`, semua perintah generate menghasilkan struktur datar (flat).                                                                                                                                                                                                                                                                                                                                                                      |

Contoh berikut menggunakan nilai boolean untuk menonaktifkan pembuatan file spec secara default untuk semua proyek:

```javascript
{
  "generateOptions": {
    "spec": false
  },
  ...
}
```

Contoh berikut menggunakan nilai boolean untuk menjadikan pembuatan file datar (flat) sebagai default untuk semua proyek:

```javascript
{
  "generateOptions": {
    "flat": true
  },
  ...
}
```

Pada contoh berikut, pembuatan file `spec` dinonaktifkan hanya untuk schematic `service` (misalnya, `nest generate service...`):

```javascript
{
  "generateOptions": {
    "spec": {
      "service": false
    }
  },
  ...
}
```

> warning **Peringatan** Saat Anda menentukan `spec` sebagai objek, kunci schematic tidak mendukung alias. Misalnya, jika Anda menetapkan `service: false` lalu men-generate sebuah service melalui aliasnya `s`, file spec tetap dibuat. Untuk mencakup nama schematic beserta aliasnya, tentukan keduanya seperti yang ditunjukkan di bawah ini.
>
> ```javascript
> {
>   "generateOptions": {
>     "spec": {
>       "service": false,
>       "s": false
>     }
>   },
>   ...
> }
> ```

#### Opsi generate khusus proyek

Selain opsi generate global, Anda dapat menentukan opsi generate khusus proyek. Opsi ini menggunakan format yang sama dengan opsi global, tetapi Anda menetapkannya langsung pada setiap proyek.

Opsi generate khusus proyek menimpa opsi generate global.

```javascript
{
  "projects": {
    "cats-project": {
      "generateOptions": {
        "spec": {
          "service": false
        }
      },
      ...
    }
  },
  ...
}
```

> warning **Peringatan** Opsi generate diterapkan dengan urutan prioritas berikut: opsi yang diteruskan pada baris perintah lebih diprioritaskan daripada opsi khusus proyek, yang selanjutnya menimpa opsi global.

#### Compiler tertentu

Mode standar dan mode monorepo menggunakan compiler default yang berbeda karena, untuk proyek yang lebih besar (yang lebih umum di dalam monorepo), Rspack dapat secara signifikan mengurangi waktu build dan menghasilkan satu file yang membundel semua komponen proyek menjadi satu. Untuk menghasilkan file secara terpisah, atur builder ke `tsc` atau `swc`.

#### Aset

Kompilasi TypeScript secara otomatis mendistribusikan output compiler (file `.js` dan `.d.ts`) ke direktori output yang ditentukan. Akan sangat praktis juga untuk mendistribusikan file non-TypeScript, seperti file `.graphql`, gambar, file `.html`, dan aset lainnya. Hal ini memungkinkan Anda memperlakukan `nest build` (dan setiap langkah kompilasi awal) sebagai langkah **build pengembangan** yang ringan, tempat Anda mengedit file non-TypeScript lalu mengompilasi dan mengujinya secara iteratif.
Aset harus berada di dalam folder `src`; jika tidak, aset tersebut tidak akan disalin.

Nilai dari kunci `assets` adalah array berisi elemen-elemen yang menentukan file yang akan didistribusikan. Elemen tersebut dapat berupa string sederhana dengan spesifikasi file bergaya `glob`, misalnya:

```typescript
"assets": ["**/*.graphql"],
"watchAssets": true,
```

Untuk kontrol yang lebih terperinci, elemen tersebut dapat berupa objek dengan kunci-kunci berikut:

- `"include"`: spesifikasi file bergaya `glob` untuk aset yang akan didistribusikan
- `"exclude"`: spesifikasi file bergaya `glob` untuk aset yang akan **dikecualikan** dari daftar `include`
- `"outDir"`: path (relatif terhadap folder root) tujuan distribusi aset. Default-nya adalah direktori output yang dikonfigurasi untuk output compiler.
- `"watchAssets"`: boolean; jika `true`, berjalan dalam mode watch, memantau aset yang ditentukan

Sebagai contoh:

```typescript
"assets": [
  { "include": "**/*.graphql", "exclude": "**/omitted.graphql", "watchAssets": true },
]
```

> warning **Peringatan** Menetapkan `watchAssets` pada property `compilerOptions` tingkat atas akan menimpa pengaturan `watchAssets` apa pun di dalam property `assets`.

#### Property proyek

Elemen ini hanya ada pada struktur mode monorepo. Anda umumnya sebaiknya tidak mengedit property ini, karena Nest menggunakannya untuk menemukan lokasi proyek dan opsi konfigurasinya di dalam monorepo.
