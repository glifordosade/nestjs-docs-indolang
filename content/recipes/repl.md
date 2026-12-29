### Read-Eval-Print-Loop (REPL)

REPL adalah lingkungan interaktif yang menerima input tunggal dari pengguna, mengeksekusinya, dan mengembalikan hasilnya kepada pengguna. Fitur REPL memungkinkan Anda memeriksa grafik dependensi dan memanggil method pada provider (dan controller) Anda secara langsung dari terminal.

#### Penggunaan

Untuk menjalankan aplikasi NestJS Anda dalam mode REPL, buat berkas `repl.ts` baru (di samping berkas `main.ts` yang sudah ada) dan tambahkan kode berikut:

```typescript
@@filename(repl)
import { repl } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  await repl(AppModule);
}
await bootstrap();
@@switch
import { repl } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  await repl(AppModule);
}
await bootstrap();
```

Kemudian jalankan REPL dari terminal Anda dengan perintah berikut:

```bash
$ npm run start -- --entryFile repl
```

> info **Petunjuk** Fungsi `repl()` mengembalikan sebuah promise yang selesai (resolve) menjadi objek [Node.js REPL server](https://nodejs.org/api/repl.html). Anda dapat meneruskan [opsi REPL Node.js](https://nodejs.org/api/repl.html#replstartoptions) sebagai argumen keduanya.

Setelah berjalan, Anda akan melihat pesan berikut di konsol Anda:

```bash
LOG [NestFactory] Starting Nest application...
LOG [InstanceLoader] AppModule dependencies initialized
LOG REPL initialized
```

Sekarang Anda dapat berinteraksi dengan grafik dependensi Anda. Misalnya, Anda dapat mengambil instance `AppService` (contoh ini menggunakan proyek pemula) dan memanggil method `getHello()`-nya:

```typescript
> get(AppService).getHello()
'Hello World!'
```

Anda dapat mengeksekusi kode JavaScript apa pun dari terminal Anda. Misalnya, Anda dapat menetapkan instance `AppController` ke variabel lokal dan menggunakan `await` untuk memanggil method async:

```typescript
> appController = get(AppController)
AppController { appService: AppService {} }
> await appController.getHello()
'Hello World!'
```

Untuk menampilkan semua method publik yang tersedia pada provider atau controller tertentu, gunakan fungsi `methods()`, sebagai berikut:

```typescript
> methods(AppController)

Methods:
 ◻ getHello
```

Untuk mencetak semua module yang terdaftar sebagai daftar, beserta controller dan provider-nya, gunakan `debug()`:

```typescript
> debug()

AppModule:
 - controllers:
  ◻ AppController
 - providers:
  ◻ AppService
```

Berikut demo singkatnya:

<figure><img src="/assets/repl.gif" alt="REPL example" /></figure>

Bagian berikut menjelaskan fungsi bawaan (native) secara lebih rinci.

#### Fungsi native

REPL NestJS bawaan dilengkapi dengan beberapa fungsi native yang tersedia secara global saat Anda menjalankan REPL. Panggil `help()` untuk melihat daftarnya.

Jika Anda tidak mengingat signature (yaitu parameter yang diharapkan dan tipe kembalian) dari suatu fungsi, gunakan `<function_name>.help`. Misalnya:

```text
> $.help
Retrieves an instance of either injectable or controller, otherwise, throws exception.
Interface: $(token: InjectionToken) => any
```

> info **Petunjuk** Interface fungsi ini ditulis dalam [sintaks ekspresi tipe fungsi TypeScript](https://www.typescriptlang.org/docs/handbook/2/functions.html#function-type-expressions).

| Fungsi     | Deskripsi                                                                                                        | Signature                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `debug`      | Mencetak semua module yang terdaftar sebagai daftar, beserta controller dan provider-nya. Teruskan sebuah module (misalnya `debug(MyModule)`) untuk mencetak komponen module tersebut saja. | `debug(moduleCls?: ClassRef \| string) => void`                       |
| `get` atau `$` | Mengambil instance dari sebuah provider atau controller; melempar exception jika tidak ditemukan.                       | `get(token: InjectionToken) => any`                                   |
| `help`       | Menampilkan semua fungsi native REPL yang tersedia.                                                                      | `help() => void`                                                      |
| `methods`    | Menampilkan semua method publik yang tersedia pada provider atau controller tertentu.                                           | `methods(token: ClassRef \| string) => void`                          |
| `resolve`    | Me-resolve instance provider atau controller yang bersifat transient atau request-scoped; melempar exception jika tidak ditemukan. | `resolve(token: InjectionToken, contextId: any) => Promise<any>`      |
| `select`     | Menavigasi pohon module, misalnya untuk mengambil instance tertentu dari module yang dipilih.        | `select(token: DynamicModule \| ClassRef) => INestApplicationContext` |

#### Mode watch

Selama pengembangan, ada baiknya menjalankan REPL dalam mode watch agar perubahan kode tercermin secara otomatis:

```bash
$ npm run start -- --watch --entryFile repl
```

Kekurangannya adalah riwayat perintah REPL akan dibuang setelah setiap reload. Untuk mempertahankannya, ubah fungsi `bootstrap()` Anda sebagai berikut:

```typescript
async function bootstrap() {
  const replServer = await repl(AppModule);
  replServer.setupHistory(".nestjs_repl_history", (err) => {
    if (err) {
      console.error(err);
    }
  });
}
```

Riwayat kini dipertahankan di antara setiap proses jalan dan reload.
