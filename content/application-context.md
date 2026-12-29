### Aplikasi standalone

Ada beberapa cara untuk memasang (mount) aplikasi Nest. Anda dapat membuat aplikasi web, microservice, atau **aplikasi standalone** Nest polos (tanpa listener jaringan apa pun). Aplikasi standalone adalah pembungkus di sekitar **IoC container** Nest, yang menyimpan seluruh class yang telah diinstansiasi. Melalui objek aplikasi standalone, Anda dapat memperoleh referensi ke instance mana pun yang ada dari module mana pun yang diimpor. Hal ini memungkinkan Anda memanfaatkan framework Nest di mana saja, termasuk pekerjaan **CRON** berbasis skrip. Anda bahkan dapat membangun **CLI** di atasnya.

#### Memulai

Untuk membuat aplikasi standalone Nest, gunakan konstruksi berikut:

```typescript
@@filename()
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  // your application logic here ...
}
await bootstrap();
```

#### Mengambil provider dari module statis

Objek aplikasi standalone memungkinkan Anda memperoleh referensi ke instance mana pun yang terdaftar di dalam aplikasi Nest. Bayangkan sebuah provider `TasksService` berada di dalam `TasksModule`, yang diimpor oleh `AppModule`. Class tersebut menyediakan serangkaian method yang ingin Anda panggil dari dalam pekerjaan CRON.

```typescript
@@filename()
const tasksService = app.get(TasksService);
```

Untuk mengakses instance `TasksService`, gunakan method `get()`. Method ini bekerja seperti **query** yang mencari instance di setiap module yang terdaftar, dan menerima token provider mana pun. Untuk pemeriksaan konteks yang ketat, teruskan objek opsi dengan property `strict: true`. Dengan opsi ini aktif, Anda harus menavigasi ke module tertentu untuk memperoleh instance dari konteks yang dipilih tersebut.

```typescript
@@filename()
const tasksService = app.select(TasksModule).get(TasksService, { strict: true });
```

Tabel berikut merangkum method yang tersedia untuk mengambil referensi instance dari objek aplikasi standalone.

<table>
  <tr>
    <td>
      <code>get()</code>
    </td>
    <td>
      Mengambil instance controller atau provider (termasuk guard, filter, dan sebagainya) yang tersedia di dalam konteks aplikasi.
    </td>
  </tr>
  <tr>
    <td>
      <code>select()</code>
    </td>
    <td>
      Menavigasi melalui graf module untuk mengambil instance tertentu dari module yang dipilih (digunakan bersama dengan mode strict, seperti dijelaskan di atas).
    </td>
  </tr>
</table>

> info **Petunjuk** Pada mode non-strict, module root dipilih secara default. Untuk memilih module lain, navigasi graf module secara manual, langkah demi langkah.

Aplikasi standalone tidak memiliki listener jaringan apa pun, sehingga fitur Nest yang terkait dengan penanganan request (misalnya middleware, interceptor, pipe, dan guard) tidak tersedia dalam konteks ini.

Sebagai contoh, meskipun Anda mendaftarkan interceptor global di aplikasi Anda lalu mengambil instance controller dengan method `app.get()`, interceptor tersebut tidak dieksekusi saat Anda memanggil method controller tersebut.

#### Mengambil provider dari module dinamis

Saat bekerja dengan [module dinamis](/fundamentals/dynamic-modules), teruskan objek yang sama yang merepresentasikan module dinamis terdaftar di aplikasi ke `app.select()`. Sebagai contoh:

```typescript
@@filename()
export const dynamicConfigModule = ConfigModule.register({ folder: './config' });

@Module({
  imports: [dynamicConfigModule],
})
export class AppModule {}
```

Anda kemudian dapat memilih module tersebut di lain waktu:

```typescript
@@filename()
const configService = app.select(dynamicConfigModule).get(ConfigService, { strict: true });
```

#### Fase terminasi

Jika Anda ingin proses Node.js keluar setelah skrip selesai (misalnya untuk skrip yang menjalankan pekerjaan CRON), panggil method `app.close()` di akhir fungsi `bootstrap()` Anda:

```typescript
@@filename()
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  // application logic...
  await app.close();
}
await bootstrap();
```

Sebagaimana dijelaskan pada bab [lifecycle events](/fundamentals/lifecycle-events), memanggil `app.close()` akan memicu hook lifecycle shutdown.

#### Contoh

Contoh yang berfungsi tersedia di [sampel aplikasi standalone](https://github.com/nestjs/nest/tree/master/sample/18-context) di GitHub.
