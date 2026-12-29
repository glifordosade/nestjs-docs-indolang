### Event Lifecycle

Sebuah aplikasi Nest, serta setiap elemen aplikasi, memiliki lifecycle yang dikelola oleh Nest. Nest menyediakan **lifecycle hook** yang memberi Anda visibilitas terhadap event lifecycle utama dan memungkinkan Anda bertindak (menjalankan kode yang terdaftar pada module, provider, atau controller Anda) saat event tersebut terjadi.

#### Urutan lifecycle

Diagram berikut menggambarkan urutan event lifecycle utama aplikasi, mulai dari waktu aplikasi di-bootstrap hingga proses Node.js berhenti. Secara keseluruhan lifecycle terbagi menjadi tiga fase: **initializing**, **running**, dan **terminating**. Dengan memahami lifecycle ini, Anda dapat merencanakan inisialisasi module dan service yang tepat, mengelola koneksi aktif, dan mematikan aplikasi secara terkendali (graceful shutdown) saat menerima sinyal terminasi.

<figure><img class="illustrative-image" src="/assets/lifecycle-events.png" /></figure>

#### Event lifecycle

Event lifecycle terjadi saat proses bootstrap dan shutdown aplikasi. Nest memanggil method lifecycle hook yang terdaftar pada module, provider, dan controller di setiap event lifecycle berikut (**shutdown hook** harus diaktifkan terlebih dahulu, seperti dijelaskan pada [Application shutdown](/fundamentals/lifecycle-events#penutupan-aplikasi)). Seperti ditunjukkan pada diagram di atas, Nest juga memanggil method dasar yang sesuai untuk memulai dan berhenti mendengarkan koneksi.

Pada tabel berikut, `onModuleInit()` dan `onApplicationBootstrap()` hanya dipicu saat aplikasi diinisialisasi: ketika Anda memanggil `app.init()` atau `app.listen()` secara eksplisit, atau ketika Anda membuat aplikasi standalone dengan `NestFactory.createApplicationContext()`, yang menginisialisasinya untuk Anda.

Hook `onModuleDestroy()`, `beforeApplicationShutdown()`, dan `onApplicationShutdown()` hanya dipicu saat Anda memanggil `app.close()` secara eksplisit, atau saat proses menerima sinyal sistem (seperti `SIGTERM`) dan Anda telah memanggil `enableShutdownHooks()` saat bootstrap aplikasi (lihat [Application shutdown](/fundamentals/lifecycle-events#penutupan-aplikasi) di bawah).

| Method lifecycle hook | Event lifecycle yang memicu pemanggilan method hook |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onModuleInit()` | Dipanggil setelah dependency milik host module selesai di-resolve. |
| `onApplicationBootstrap()` | Dipanggil setelah semua module selesai diinisialisasi, namun sebelum mulai mendengarkan koneksi. |
| `onModuleDestroy()`\* | Dipanggil setelah sinyal terminasi (misalnya, `SIGTERM`) diterima. |
| `beforeApplicationShutdown()`\* | Dipanggil setelah semua handler `onModuleDestroy()` selesai (Promise di-resolve atau di-reject);<br />setelah selesai (Promise di-resolve atau di-reject), semua koneksi yang ada akan ditutup (`app.close()` dipanggil). |
| `onApplicationShutdown()`\* | Dipanggil setelah koneksi ditutup, sebagai langkah terakhir dari `app.close()`. |

\* Untuk event ini, jika Anda tidak memanggil `app.close()` secara eksplisit, Anda harus mengaktifkannya secara eksplisit (opt in) agar bekerja dengan sinyal sistem seperti `SIGTERM`. Lihat [Application shutdown](/fundamentals/lifecycle-events#penutupan-aplikasi) di bawah.

> info **Petunjuk** Transporter microservice dengan opsi `gracefulShutdown` (lihat [TCP](/microservices/basics#memulai), [Redis](/microservices/redis#opsi), [NATS](/microservices/nats#opsi), [MQTT](/microservices/mqtt#opsi), [RabbitMQ](/microservices/rabbitmq#opsi), dan [gRPC](/microservices/grpc#opsi)) memungkinkan request dan event yang sedang ditangani selesai sebelum `onApplicationShutdown()` dipanggil.

> warning **Peringatan** Lifecycle hook yang tercantum di atas tidak dipicu untuk class dengan **request scope**. Class dengan request scope tidak terikat dengan lifecycle aplikasi, dan masa hidupnya tidak dapat diprediksi. Class tersebut dibuat secara eksklusif untuk setiap request dan dibersihkan oleh garbage collector setelah response dikirim.

> info **Petunjuk** Nest memanggil `onModuleInit()` dan `onApplicationBootstrap()` module demi module, diurutkan berdasarkan jarak setiap module dari root module dalam import graph: module yang diimpor paling dalam (dan module global) dijalankan terlebih dahulu, dan root module dijalankan paling akhir. Hook setiap module akan di-await sebelum Nest melanjutkan ke module berikutnya. Shutdown hook berjalan dalam urutan terbalik.

#### Penggunaan

Setiap lifecycle hook direpresentasikan oleh sebuah interface. Interface secara teknis bersifat opsional karena tidak lagi ada setelah kompilasi TypeScript. Meskipun demikian, menggunakannya merupakan praktik yang baik untuk mendapatkan manfaat dari pengetikan yang kuat (strong typing) dan dukungan alat editor. Untuk mendaftarkan lifecycle hook, implementasikan interface yang sesuai. Misalnya, untuk mendaftarkan method yang akan dipanggil selama inisialisasi module pada class tertentu (misalnya, controller, provider, atau module), implementasikan interface `OnModuleInit` dengan menyediakan method `onModuleInit()`:

```typescript
@@filename()
import { Injectable, OnModuleInit } from '@nestjs/common';

@Injectable()
export class UsersService implements OnModuleInit {
  onModuleInit() {
    console.log(`The module has been initialized.`);
  }
}
@@switch
import { Injectable } from '@nestjs/common';

@Injectable()
export class UsersService {
  onModuleInit() {
    console.log(`The module has been initialized.`);
  }
}
```

#### Inisialisasi asinkron

Baik hook `OnModuleInit` maupun `OnApplicationBootstrap` memungkinkan Anda menunda proses inisialisasi aplikasi. Kembalikan sebuah `Promise`, atau tandai method sebagai `async` dan gunakan `await` untuk menunggu penyelesaian operasi asinkron di dalam badan method.

```typescript
@@filename()
async onModuleInit(): Promise<void> {
  await this.fetch();
}
@@switch
async onModuleInit() {
  await this.fetch();
}
```

#### Penutupan aplikasi

Hook `onModuleDestroy()`, `beforeApplicationShutdown()`, dan `onApplicationShutdown()` dipanggil pada fase penghentian (terminating), sebagai respons terhadap pemanggilan eksplisit ke `app.close()` atau, jika Anda mengaktifkannya, saat menerima sinyal sistem seperti `SIGTERM`. Fitur ini sering digunakan dengan [Kubernetes](https://kubernetes.io/) untuk mengelola lifecycle kontainer, dengan dyno [Heroku](https://www.heroku.com/), dan dengan layanan serupa.

Listener shutdown hook menggunakan sumber daya sistem, sehingga secara bawaan dinonaktifkan. Untuk menggunakan shutdown hook, Anda **harus mengaktifkan listener** dengan memanggil `enableShutdownHooks()`:

```typescript
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Starts listening for shutdown hooks
  app.enableShutdownHooks();

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
```

> warning **Peringatan** Karena keterbatasan bawaan platform, NestJS memiliki dukungan terbatas untuk application shutdown hook di Windows. Anda dapat mengharapkan `SIGINT` berfungsi, begitu juga `SIGBREAK` dan, sampai batas tertentu, `SIGHUP`. Namun, `SIGTERM` tidak pernah berfungsi di Windows, karena penghentian proses di Task Manager bersifat tanpa syarat (tidak ada cara bagi aplikasi untuk mendeteksi atau mencegahnya). Untuk mempelajari lebih lanjut cara `SIGINT`, `SIGBREAK`, dan sinyal lainnya ditangani di Windows, lihat [dokumentasi penanganan sinyal libuv](https://docs.libuv.org/en/v1.x/signal.html) dan dokumentasi Node.js mengenai [signal events](https://nodejs.org/api/process.html#process_signal_events).

> info **Petunjuk** `enableShutdownHooks()` menggunakan memori dengan menjalankan listener. Saat Anda menjalankan beberapa aplikasi Nest dalam satu proses Node.js (misalnya, selama pengujian paralel), Node.js mungkin memberi peringatan tentang terlalu banyak listener. Oleh karena itu, shutdown hook tidak diaktifkan secara bawaan. Perhatikan hal ini saat menjalankan beberapa instance dalam satu proses Node.js.

Ketika aplikasi menerima sinyal terminasi, aplikasi akan memanggil setiap method `onModuleDestroy()`, `beforeApplicationShutdown()`, dan `onApplicationShutdown()` yang terdaftar, secara berurutan. `beforeApplicationShutdown()` dan `onApplicationShutdown()` menerima sinyal yang sesuai sebagai parameter pertamanya (`onModuleDestroy()` tidak menerima argumen). Jika method yang terdaftar mengembalikan sebuah promise, Nest tidak akan melanjutkan urutan tersebut hingga promise tersebut di-resolve atau di-reject.

```typescript
@@filename()
@Injectable()
class UsersService implements OnApplicationShutdown {
  onApplicationShutdown(signal: string) {
    console.log(signal); // e.g., "SIGINT"
  }
}
@@switch
@Injectable()
class UsersService {
  onApplicationShutdown(signal) {
    console.log(signal); // e.g., "SIGINT"
  }
}
```

> info **Petunjuk** Memanggil `app.close()` tidak menghentikan proses Node.js. Pemanggilan tersebut hanya menjalankan urutan shutdown (hook `onModuleDestroy()`, `beforeApplicationShutdown()`, dan `onApplicationShutdown()`, serta menutup server yang mendasarinya). Jika terdapat interval aktif, tugas latar belakang yang berjalan lama, dan sebagainya, proses tidak akan keluar dengan sendirinya.
