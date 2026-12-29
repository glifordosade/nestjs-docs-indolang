### Ikhtisar

> info **Petunjuk** Bab ini membahas integrasi Nest Devtools dengan framework Nest. Jika Anda mencari aplikasi Devtools, kunjungi situs web [Devtools](https://devtools.nestjs.com).

Nest Devtools memberi Anda tampilan internal aplikasi yang interaktif dan selalu mutakhir: module, provider, controller, serta route dan event yang menghubungkan semuanya. Alih-alih menyusun gambaran tersebut secara manual dari impor dan tanda tangan konstruktor, Anda mendapatkan grafik langsung yang dapat dicari, difilter, dan diklik. Bab ini memandu Anda menghubungkan aplikasi lokal ke Devtools untuk pertama kalinya.

Memulainya hanya membutuhkan waktu kurang dari lima menit. Buka file `main.ts` Anda dan atur atribut `snapshot` menjadi `true` pada objek opsi aplikasi:

```typescript
async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    snapshot: true,
  });
  await app.listen(3000);
}
```

Ini memberi tahu Nest untuk mengumpulkan metadata yang dibutuhkan Devtools guna merekonstruksi dan memvisualisasikan grafik dependensi aplikasi Anda.

Selanjutnya, instal package integrasi Devtools:

```bash
$ npm i @nestjs/devtools-integration
```

Setelah package terinstal, buka `app.module.ts` dan impor `DevtoolsModule`:

```typescript
@Module({
  imports: [
    DevtoolsModule.register({
      http: process.env.NODE_ENV !== 'production',
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
```

> info **Catatan** Kami memeriksa `NODE_ENV` di sini karena `DevtoolsModule` tidak boleh pernah dijalankan di produksi.

Flag `http` mengontrol apakah `DevtoolsModule` memulai server introspeksinya atau tidak. Jika flag dinonaktifkan, module tidak mengekspos apa pun, yang menjadi jaring pengaman yang Anda inginkan jika konfigurasi ini tidak sengaja lolos dari tinjauan. Overhead runtime-nya dapat diabaikan: dengan `snapshot` diaktifkan, Nest mengumpulkan metadata grafik satu kali saat aplikasi melakukan bootstrap, sehingga penanganan request reguler aplikasi Anda tidak terpengaruh.

Setelah `DevtoolsModule` diimpor dan aplikasi Anda berjalan (`npm run start:dev`), buka [Devtools](https://devtools.nestjs.com) untuk melihat grafik hasil introspeksi Anda.

<figure><img src="/assets/devtools/modules-graph.png" /></figure>

> info **Petunjuk** Setiap module terhubung ke `InternalCoreModule`, sebuah module global yang selalu diimpor Nest ke dalam root module. Karena terdaftar secara global, Nest menggambar garis penghubung antara module tersebut dan setiap module lain di aplikasi Anda. Untuk merapikan tampilan, centang kotak **Hide global modules** di sidebar.

Di balik layar, `DevtoolsModule` memulai server HTTP ringan (secara default pada port 8000) yang digunakan dasbor untuk melakukan introspeksi aplikasi Anda secara real time. Tidak diperlukan konfigurasi tambahan. Jika port 8000 sudah digunakan, teruskan port lain menggunakan opsi `port` dari `DevtoolsModule.register()`.

Untuk memastikan semuanya terhubung dengan benar, alihkan tampilan grafik ke "Classes". Anda seharusnya melihat sesuatu seperti ini:

<figure><img src="/assets/devtools/classes-graph.png" /></figure>

Klik node mana saja untuk membuka popup dengan tombol **"Focus"** yang mengisolasinya pada grafik, atau gunakan bilah pencarian di sidebar untuk langsung menuju ke node tertentu.

> info **Petunjuk** Mengklik **Inspect** akan membawa Anda ke halaman `/debug` dengan node tersebut sudah terpilih, yang berguna untuk menelusuri provider atau controller tertentu.

<figure><img src="/assets/devtools/node-popup.png" /></figure>

> info **Petunjuk** Membutuhkan snapshot untuk dokumentasi atau pull request? Klik **Export as PNG** di pojok kanan bawah grafik.

Kontrol di sidebar memungkinkan Anda mempersempit jarak kedekatan edge, yang membantu Anda memperbesar tampilan pada cabang tertentu dari aplikasi Anda:

<figure><img src="/assets/devtools/subtree-view.png" /></figure>

Ini adalah cara yang sangat baik untuk melakukan onboarding **anggota tim baru** dengan menunjukkan secara tepat bagaimana aplikasi saling terhubung. Ini juga sama bergunanya saat Anda mengekstrak sebuah module (misalnya, `TasksModule`) beserta semua dependensinya sebelum memecah aplikasi besar menjadi layanan yang lebih kecil.

Segala sesuatu di Graph Explorer tetap sinkron dengan aplikasi Anda yang sedang berjalan: muat ulang, dan setiap perubahan yang Anda buat pada module atau provider Anda langsung tercermin. Tidak ada langkah build atau dokumentasi terpisah yang perlu selalu diperbarui; grafik tersebut **adalah** dokumentasinya.

Lihat **Graph Explorer** beraksi:

<figure>
  <iframe
    width="1000"
    height="565"
    src="https://www.youtube.com/embed/bW8V-ssfnvM"
    title="YouTube video player"
    frameBorder="0"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowFullScreen
  ></iframe>
</figure>

#### Melakukan debugging error "Cannot resolve dependency"

> info **Catatan** Tersedia untuk `@nestjs/core` 9.3.10 ke atas.

Jika Anda sudah cukup lama bekerja dengan Nest, Anda mungkin pernah menemui error **"Cannot resolve dependency"**. Error ini sering kali menjadi error pertama yang dilihat anggota tim baru, dan pada aplikasi berskala besar bisa sulit dilacak: stack trace memberi tahu Anda apa yang hilang, tetapi tidak menjelaskan alasannya atau di mana dalam rantai provider yang bersarang dalam penyambungannya terputus. Devtools mengubah proses tebak-tebakan ini menjadi diagnosis visual yang cepat.

Mulailah dengan memperbarui pemanggilan `bootstrap()` di `main.ts`:

```typescript
bootstrap().catch((err) => {
  writeFileSync('graph.json', PartialGraphHost.toString() ?? '');
  process.exit(1);
});
```

> info **Petunjuk** `PartialGraphHost` diekspor dari `@nestjs/core`, dan `writeFileSync` dari `node:fs`.

Anda juga perlu mengatur `abortOnError` menjadi `false`:

```typescript
const app = await NestFactory.create(AppModule, {
  snapshot: true,
  abortOnError: false, // <--- THIS
});
```

Mulai sekarang, setiap kali aplikasi Anda gagal melakukan bootstrap dengan error **"Cannot resolve dependency"**, aplikasi akan menulis file `graph.json` (grafik parsial) ke root proyek Anda. Seret dan lepas file tersebut ke Devtools (alihkan dari mode "Interactive" ke "Preview" terlebih dahulu) untuk melihat secara tepat di mana kesalahannya terjadi:

<figure><img src="/assets/devtools/drag-and-drop.png" /></figure>

Setelah diunggah, Anda akan melihat grafik beserta dialog yang merangkum apa yang terjadi:

<figure><img src="/assets/devtools/partial-graph-modules-view.png" /></figure>

`TasksModule` yang disorot adalah bagian yang perlu diperiksa, dan dialog tersebut memberi Anda petunjuk cara memperbaikinya.

Beralih ke tampilan "Classes" akan memperlihatkan gambaran lengkapnya:

<figure><img src="/assets/devtools/partial-graph-classes-view.png" /></figure>

Grafik tersebut menjelaskannya dengan gamblang: `DiagnosticsService`, yang menjadi dependensi `TasksService`, tidak tersedia dalam konteks `TasksModule`. Solusinya adalah mengimpor `DiagnosticsModule` ke dalam `TasksModule`.

Proses yang seharusnya lambat karena harus melacak impor secara manual di berbagai file sambil berharap tidak ada yang terlewat, kini berubah menjadi hanya beberapa klik. Ini adalah perubahan alur kerja kecil, tetapi manfaatnya terasa cepat pada basis kode dengan puluhan module.

#### Routes explorer

Halaman **Routes explorer** menampilkan setiap entrypoint yang didaftarkan oleh aplikasi Anda:

<figure><img src="/assets/devtools/routes.png" /></figure>

> info **Petunjuk** Halaman ini tidak terbatas pada route HTTP saja. Halaman ini juga mencakup WebSockets, gRPC, resolver GraphQL, dan lainnya.

Entrypoint dikelompokkan berdasarkan controller induknya, dan Anda dapat menggunakan bilah pencarian untuk langsung menuju ke entrypoint yang Anda cari.

Klik entrypoint mana saja untuk menampilkan **grafik alur** dari jalur eksekusi lengkapnya: setiap guard, interceptor, dan pipe yang terikat pada route tersebut. Ini adalah cara tercepat untuk memahami bagaimana sebuah request mengalir melalui aplikasi Anda, atau untuk mencari tahu mengapa guard, interceptor, atau pipe tertentu tidak berjalan saat Anda mengharapkannya.

Tampilan ini paling bermanfaat pada aplikasi yang berkembang secara organik, di mana guard yang sama mungkin diterapkan di tingkat controller di satu tempat dan per route di tempat lain. Alih-alih membaca decorator yang tersebar di seluruh basis kode, Anda mendapatkan urutan eksekusi aktual yang telah diselesaikan untuk route tersebut.

#### Playground

Untuk menjalankan kode terhadap aplikasi Anda tanpa melakukan deploy ulang, buka halaman **Playground**:

<figure><img src="/assets/devtools/sandbox.png" /></figure>

Playground memungkinkan Anda menguji dan melakukan debugging endpoint **secara real time**, sehingga Anda dapat melacak masalah tanpa perlu menggunakan HTTP client terpisah. Anda dapat melewati lapisan autentikasi sepenuhnya, tanpa langkah login tambahan atau akun pengujian khusus. Untuk aplikasi berbasis event, Anda dapat memicu event langsung dari Playground untuk melihat secara tepat bagaimana aplikasi Anda merespons.

Apa pun yang dicatat oleh kode Anda akan dialirkan ke konsol Playground, sehingga Anda selalu mengetahui apa yang terjadi di balik layar.

Jalankan kode **secara langsung** dan lihat hasilnya seketika, tanpa rebuild dan tanpa restart server.

> info **Petunjuk** Request Playground diautentikasi dengan token sesi sandbox. `DevtoolsModule` menghasilkan token baru setiap kali aplikasi dimulai dan mencetaknya ke konsol (`Sandbox session token: ...`). Berikan token ini ke Devtools untuk menjalankan kode di Playground.

<figure><img src="/assets/devtools/sandbox-table.png" /></figure>

> info **Petunjuk** Gunakan `console.table()` (atau `table()`) untuk mencetak larik objek dengan rapi.

Lihat **Playground** beraksi:

<figure>
  <iframe
    width="1000"
    height="565"
    src="https://www.youtube.com/embed/liSxEN_VXKM"
    title="YouTube video player"
    frameBorder="0"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowFullScreen
  ></iframe>
</figure>

#### Penganalisis performa bootstrap

Untuk mengetahui apa yang memperlambat startup aplikasi Anda, buka halaman **Bootstrap performance**. Halaman ini mencantumkan setiap node class (controller, provider, enhancer, dan lainnya) beserta waktu instansiasinya:

<figure><img src="/assets/devtools/bootstrap-performance.png" /></figure>

Ini adalah cara tercepat untuk menemukan bagian paling lambat dari proses bootstrap Anda. Hal ini sangat penting ketika waktu startup berada pada jalur kritis, seperti di lingkungan serverless di mana setiap milidetik sangat berarti.

Bootstrap yang lambat biasanya memiliki beberapa penyebab umum: pekerjaan sinkron yang berat di dalam konstruktor, provider yang menunggu panggilan eksternal yang lambat di `onModuleInit`, atau module yang menginstansiasi jauh lebih banyak dependensi daripada yang dibutuhkan. Karena diurutkan berdasarkan waktu instansiasi, halaman ini membuat anomali tersebut langsung terlihat sekilas, tanpa perlu menyebarkan pemanggilan `console.time()` di seluruh basis kode Anda.

#### Audit

Devtools secara otomatis menganalisis grafik terserialisasi Anda dan menampilkan error, peringatan, serta petunjuk yang layak mendapat perhatian Anda. Anda dapat menemukannya di halaman **Audit**:

<figure><img src="/assets/devtools/audit.png" /></figure>

> info **Petunjuk** Tangkapan layar di atas hanya menampilkan sebagian contoh dari aturan audit yang tersedia.

Anggap saja ini sebagai linter untuk arsitektur aplikasi Anda: cara cepat untuk menangkap masalah sebelum masalah tersebut menghambat Anda. Beberapa aturan bawaan menandai masalah yang biasanya baru Anda temukan dengan cara sulit: controller yang memuat jauh lebih banyak route dibandingkan controller lainnya, module yang menarik dependensi dalam jumlah yang tidak biasa, provider bernama `SomethingGuard` yang tidak pernah didaftarkan sebagai guard, atau provider berlingkup request yang merupakan kandidat kuat untuk [durable providers](/fundamentals/injection-scopes#durable-providers). Suite pengujian Anda tidak akan menangkap hal-hal ini, padahal justru hal seperti inilah yang memperlambat basis kode dari waktu ke waktu.

#### Pratinjau file statis

Untuk menyimpan grafik terserialisasi ke dalam file, gunakan kode berikut:

```typescript
await app.listen(3000); // OR await app.init()
writeFileSync('./graph.json', app.get(SerializedGraph).toString());
```

> info **Petunjuk** `SerializedGraph` diekspor dari `@nestjs/core`.

Kemudian seret dan lepas (atau unggah) file tersebut:

<figure><img src="/assets/devtools/drag-and-drop.png" /></figure>

Ini berguna ketika Anda ingin berbagi grafik dengan rekan kerja, melampirkannya pada laporan bug, atau menganalisisnya secara offline, tanpa menjalankan aplikasi Anda.
