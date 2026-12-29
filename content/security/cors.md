### CORS

Cross-origin resource sharing (CORS) adalah mekanisme yang memungkinkan sumber daya di-request dari domain lain. Di balik layar, Nest menggunakan package Express [cors](https://github.com/expressjs/cors) atau package Fastify [@fastify/cors](https://github.com/fastify/fastify-cors), bergantung pada platform yang digunakan. Package-package ini menyediakan berbagai opsi yang dapat Anda sesuaikan dengan kebutuhan Anda.

#### Memulai

Untuk mengaktifkan CORS, panggil method `enableCors()` pada objek aplikasi Nest.

```typescript
const app = await NestFactory.create(AppModule);
app.enableCors();
await app.listen(process.env.PORT ?? 3000);
```

Method `enableCors()` menerima objek konfigurasi opsional. Property yang tersedia dijelaskan dalam dokumentasi resmi [opsi konfigurasi CORS](https://github.com/expressjs/cors#configuration-options). Sebagai alternatif, teruskan [fungsi callback](https://github.com/expressjs/cors#customizing-cors-settings-dynamically-per-request) yang menghitung objek konfigurasi untuk setiap request.

Anda juga dapat mengaktifkan CORS melalui objek opsi pada method `create()`. Atur property `cors` ke `true` untuk mengaktifkan CORS dengan pengaturan default, atau teruskan [objek konfigurasi CORS](https://github.com/expressjs/cors#configuration-options) atau [fungsi callback](https://github.com/expressjs/cors#customizing-cors-settings-dynamically-per-request) sebagai nilai property `cors` untuk menyesuaikan perilakunya.

```typescript
const app = await NestFactory.create(AppModule, { cors: true });
await app.listen(process.env.PORT ?? 3000);
```

#### Origin yang diizinkan secara default

Tanpa opsi `origin`, seperti dengan `enableCors()` atau `cors: true`, setiap adapter menjawab request dari origin mana pun dengan `Access-Control-Allow-Origin: *`. Situs web mana pun kemudian dapat memanggil API Anda dari browser pengunjung dan membaca response-nya. Browser tidak akan membagikan response untuk request yang membawa cookie atau autentikasi HTTP, tetapi request tersebut datang dari jaringan pengunjung, sehingga API yang memercayai lokasi jaringannya, seperti layanan intranet atau yang berada di balik allowlist IP, dapat dibaca dari situs mana pun.

Untuk menerima request hanya dari frontend Anda sendiri, cantumkan origin mereka:

```typescript
app.enableCors({
  origin: ['https://app.example.com', 'https://admin.example.com'],
});
```

> warning **Peringatan** Jangan gabungkan `origin: true` dengan `credentials: true`. `origin: true` mengembalikan header `Origin` dari request, sehingga situs web mana pun dapat mengirim request terautentikasi atas nama pengguna yang sudah masuk dan membaca response-nya.

#### Method yang diizinkan secara default

Kedua package tidak memiliki nilai default yang sama, sehingga `enableCors()` tanpa opsi tidak mengumumkan `Access-Control-Allow-Methods` yang sama pada kedua platform. Package Express [cors](https://github.com/expressjs/cors) menjawab `GET,HEAD,PUT,PATCH,POST,DELETE`, sedangkan [@fastify/cors](https://github.com/fastify/fastify-cors) hanya menjawab [method CORS-safelisted](https://fetch.spec.whatwg.org/#methods): `GET,HEAD,POST`.

> warning **Peringatan** Pada Fastify, request cross-origin `PUT`, `PATCH`, atau `DELETE` ditolak pada tahap preflight kecuali Anda mencantumkan method tersebut sendiri. Kode aplikasi yang sama dapat berjalan di Express.

Kedua package membaca opsi `methods` yang sama, jadi tentukan secara eksplisit kapan pun API Anda dipanggil dari origin lain dengan method di luar safelist. Opsi ini diterima oleh `enableCors()` maupun oleh property `cors` pada objek opsi `create()`.

```typescript
app.enableCors({
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE'],
});
```
