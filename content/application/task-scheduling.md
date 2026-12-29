### Penjadwalan tugas

Penjadwalan tugas memungkinkan Anda menjalankan kode arbitrer (method atau fungsi) pada tanggal dan waktu tertentu, pada interval berulang, atau sekali setelah penundaan yang ditentukan. Di dunia Linux, hal ini sering ditangani pada tingkat OS oleh alat seperti [cron](https://en.wikipedia.org/wiki/Cron). Untuk aplikasi Node.js, beberapa package meniru fungsionalitas seperti cron. Nest menyediakan package `@nestjs/schedule`, yang terintegrasi dengan package Node.js populer [cron](https://github.com/kelektiv/node-cron). Bab ini membahas package `@nestjs/schedule`.

#### Instalasi

Untuk mulai menggunakannya, instal dependensi yang diperlukan.

```bash
$ npm install --save @nestjs/schedule
```

Untuk mengaktifkan penjadwalan job, impor `ScheduleModule` ke dalam root `AppModule` dan panggil static method `forRoot()`, seperti yang ditunjukkan di bawah ini:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

@Module({
  imports: [
    ScheduleModule.forRoot()
  ],
})
export class AppModule {}
```

Pemanggilan `forRoot()` menginisialisasi scheduler dan mendaftarkan semua <a href="application/task-scheduling#declarative-cron-jobs">cron job</a>, <a href="application/task-scheduling#declarative-timeouts">timeout</a>, dan <a href="application/task-scheduling#declarative-intervals">interval</a> deklaratif yang ada di dalam aplikasi Anda. Job yang dijadwalkan dimulai pada lifecycle hook `onApplicationBootstrap`, yang memastikan bahwa semua module telah dimuat dan mendeklarasikan job terjadwalnya.

> warning **Peringatan** Panggil `forRoot()` hanya di satu module. Setiap impor tambahan akan mendaftarkan ulang setiap handler `@Cron()`, `@Interval()`, dan `@Timeout()` di aplikasi Anda, sehingga mengimpornya di tiga module akan membuat setiap job berjalan tiga kali.

#### Cron job deklaratif

Sebuah cron job menjadwalkan fungsi arbitrer (pemanggilan method) agar berjalan secara otomatis. Cron job dapat berjalan:

- Sekali, pada tanggal dan waktu yang ditentukan.
- Secara berulang. Job berulang dapat berjalan pada waktu tertentu dalam interval yang ditentukan (misalnya, sekali per jam, sekali per minggu, sekali setiap 5 menit).

Deklarasikan cron job dengan menerapkan decorator `@Cron()` pada method yang berisi kode untuk dieksekusi, sebagai berikut:

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  @Cron('45 * * * * *')
  handleCron() {
    this.logger.debug('Called when the current second is 45');
  }
}
```

Pada contoh ini, method `handleCron()` dipanggil setiap kali detik saat ini adalah `45`. Dengan kata lain, method tersebut berjalan sekali per menit, pada detik ke-45.

Decorator `@Cron()` mendukung [pola cron](https://man7.org/linux/man-pages/man5/crontab.5.html) standar berikut:

- Tanda bintang (misalnya, `*`)
- Rentang dan daftar (misalnya, `1-3,5`)
- Langkah (misalnya, `*/2`)

Pada contoh di atas, kita meneruskan `45 * * * * *` ke decorator. Keterangan berikut menunjukkan bagaimana setiap posisi dalam string pola cron diinterpretasikan:

<pre class="language-javascript"><code class="language-javascript">
* * * * * *
| | | | | |
| | | | | hari dalam minggu
| | | | bulan
| | | tanggal dalam bulan
| | jam
| menit
detik (opsional)
</code></pre>

Beberapa contoh pola cron adalah:

<table>
  <tbody>
    <tr>
      <td><code>* * * * * *</code></td>
      <td>setiap detik</td>
    </tr>
    <tr>
      <td><code>45 * * * * *</code></td>
      <td>setiap menit, pada detik ke-45</td>
    </tr>
    <tr>
      <td><code>0 10 * * * *</code></td>
      <td>setiap jam, di awal menit ke-10</td>
    </tr>
    <tr>
      <td><code>0 */30 9-17 * * *</code></td>
      <td>setiap 30 menit antara pukul 09.00 dan 17.00</td>
    </tr>
   <tr>
      <td><code>0 30 11 * * 1-5</code></td>
      <td>Senin hingga Jumat pukul 11.30</td>
    </tr>
  </tbody>
</table>

Package `@nestjs/schedule` menyediakan enum `CronExpression` dengan pola cron yang umum digunakan. Anda dapat menggunakan enum ini sebagai berikut:

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  @Cron(CronExpression.EVERY_30_SECONDS)
  handleCron() {
    this.logger.debug('Called every 30 seconds');
  }
}
```

Pada contoh ini, method `handleCron()` dipanggil setiap `30` detik. Setiap method yang dianotasikan dengan `@Cron()` secara otomatis dibungkus dalam blok `try-catch`, sehingga jika terjadi exception, exception tersebut akan dicatat ke konsol.

Sebagai alternatif, Anda dapat memberikan objek JavaScript `Date` ke decorator `@Cron()`. Hal ini menyebabkan job dieksekusi tepat satu kali, pada tanggal yang ditentukan.

> info **Petunjuk** Gunakan aritmatika tanggal JavaScript untuk menjadwalkan job relatif terhadap tanggal saat ini. Misalnya, `@Cron(new Date(Date.now() + 10 * 1000))` menjadwalkan job agar berjalan 10 detik setelah aplikasi dimulai.

Anda juga dapat memberikan opsi tambahan sebagai parameter kedua pada decorator `@Cron()`.

<table>
  <tbody>
    <tr>
      <td><code>name</code></td>
      <td>
        Memungkinkan Anda mengakses dan mengontrol cron job setelah dideklarasikan.
      </td>
    </tr>
    <tr>
      <td><code>timeZone</code></td>
      <td>
        Menentukan zona waktu untuk eksekusi. Opsi ini memodifikasi waktu aktual relatif terhadap zona waktu Anda. Jika zona waktu tidak valid, error akan dilempar. Anda dapat memeriksa semua zona waktu yang tersedia di situs web <a href="http://momentjs.com/timezone/">Moment Timezone</a>.
      </td>
    </tr>
    <tr>
      <td><code>utcOffset</code></td>
      <td>
        Menentukan offset zona waktu Anda alih-alih menggunakan opsi <code>timeZone</code>. Jangan menggabungkannya dengan <code>timeZone</code>.
      </td>
    </tr>
    <tr>
      <td><code>waitForCompletion</code></td>
      <td>
        Jika <code>true</code>, tidak ada instance tambahan dari cron job yang berjalan hingga callback <code>onTick</code> saat ini selesai. Setiap eksekusi terjadwal baru yang terjadi saat cron job saat ini sedang berjalan akan dilewati sepenuhnya.
      </td>
    </tr>
    <tr>
      <td><code>disabled</code></td>
      <td>
        Jika <code>true</code>, job tidak dieksekusi sama sekali (nilai default <code>false</code>).
      </td>
    </tr>
  </tbody>
</table>

```typescript
import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class NotificationService {
  @Cron('* * 0 * * *', {
    name: 'notifications',
    timeZone: 'Europe/Paris',
  })
  triggerNotifications() {}
}
```

Dengan <a href="/application/task-scheduling#dynamic-schedule-module-api">API dinamis</a>, Anda dapat mengakses dan mengontrol cron job setelah dideklarasikan, atau membuat cron job secara dinamis (dengan pola cron yang ditentukan saat runtime). Untuk mengakses cron job deklaratif melalui API, Anda harus mengaitkan job tersebut dengan sebuah nama dengan meneruskan property `name` di dalam objek opsi (argumen kedua opsional dari decorator).

#### Interval deklaratif

Untuk mendeklarasikan bahwa sebuah method harus berjalan pada interval (berulang) yang ditentukan, awali definisi method dengan decorator `@Interval()`. Teruskan nilai interval ke decorator sebagai angka dalam milidetik, seperti yang ditunjukkan di bawah ini:

```typescript
@Interval(10000)
handleInterval() {
  this.logger.debug('Called every 10 seconds');
}
```

> info **Petunjuk** Mekanisme ini menggunakan fungsi JavaScript `setInterval()` di balik layar. Anda juga dapat menggunakan cron job untuk menjadwalkan job berulang.

Untuk mengontrol interval deklaratif Anda dari luar class yang mendeklarasikannya melalui <a href="/application/task-scheduling#dynamic-schedule-module-api">API dinamis</a>, kaitkan interval tersebut dengan sebuah nama menggunakan konstruksi berikut:

```typescript
@Interval('notifications', 2500)
handleInterval() {}
```

Setiap method yang dianotasikan dengan `@Interval()` secara otomatis dibungkus dalam blok `try-catch`, sehingga jika terjadi exception, exception tersebut akan dicatat ke konsol.

<a href="application/task-scheduling#dynamic-intervals">API dinamis</a> juga memungkinkan **pembuatan** interval dinamis, di mana property interval ditentukan saat runtime, serta **mencantumkan dan menghapusnya**.

<app-banner-enterprise></app-banner-enterprise>

#### Timeout deklaratif

Untuk mendeklarasikan bahwa sebuah method harus berjalan satu kali setelah timeout yang ditentukan, awali definisi method dengan decorator `@Timeout()`. Teruskan offset waktu dari startup aplikasi (dalam milidetik) ke decorator, seperti yang ditunjukkan di bawah ini:

```typescript
@Timeout(5000)
handleTimeout() {
  this.logger.debug('Called once after 5 seconds');
}
```

> info **Petunjuk** Mekanisme ini menggunakan fungsi JavaScript `setTimeout()` di balik layar.

Setiap method yang dianotasikan dengan `@Timeout()` secara otomatis dibungkus dalam blok `try-catch`, sehingga jika terjadi exception, exception tersebut akan dicatat ke konsol.

Untuk mengontrol timeout deklaratif Anda dari luar class yang mendeklarasikannya melalui <a href="/application/task-scheduling#dynamic-schedule-module-api">API dinamis</a>, kaitkan timeout tersebut dengan sebuah nama menggunakan konstruksi berikut:

```typescript
@Timeout('notifications', 2500)
handleTimeout() {}
```

<a href="application/task-scheduling#dynamic-timeouts">API dinamis</a> juga memungkinkan **pembuatan** timeout dinamis, di mana property timeout ditentukan saat runtime, serta **mencantumkan dan menghapusnya**.

#### API module jadwal dinamis

Module `@nestjs/schedule` menyediakan API dinamis untuk mengelola <a href="application/task-scheduling#declarative-cron-jobs">cron job</a>, <a href="application/task-scheduling#declarative-timeouts">timeout</a>, dan <a href="application/task-scheduling#declarative-intervals">interval</a> deklaratif. API ini juga memungkinkan Anda membuat dan mengelola cron job, timeout, dan interval **dinamis**, yang property-nya ditentukan saat runtime.

#### Cron job dinamis

Dapatkan referensi ke instance `CronJob` berdasarkan nama dari mana saja di dalam kode Anda menggunakan API `SchedulerRegistry`. Pertama, injeksikan `SchedulerRegistry` menggunakan constructor injection standar:

```typescript
constructor(private schedulerRegistry: SchedulerRegistry) {}
```

> info **Petunjuk** Impor `SchedulerRegistry` dari package `@nestjs/schedule`.

Kemudian gunakan di dalam sebuah class. Asumsikan sebuah cron job dibuat dengan deklarasi berikut:

```typescript
@Cron('* * 8 * * *', {
  name: 'notifications',
})
triggerNotifications() {}
```

Akses job ini menggunakan cara berikut:

```typescript
const job = this.schedulerRegistry.getCronJob('notifications');

job.stop();
console.log(job.lastDate());
```

Method `getCronJob()` mengembalikan cron job yang diberi nama tersebut. Objek `CronJob` yang dikembalikan memiliki method berikut:

- `stop()` - menghentikan job yang dijadwalkan untuk berjalan.
- `start()` - memulai ulang job yang telah dihentikan.
- `setTime(time: CronTime)` - memperbarui jadwal dan memulai ulang job hanya jika job tersebut sudah berjalan. Jika job sedang dihentikan, panggil `start()` untuk menjalankannya pada jadwal baru.
- `lastDate()` - mengembalikan JavaScript `Date` yang merepresentasikan eksekusi terakhir job, atau `null` jika belum pernah berjalan.
- `nextDate()` - mengembalikan representasi `DateTime` dari tanggal saat eksekusi job berikutnya dijadwalkan.
- `nextDates(count: number)` - mengembalikan array (berukuran `count`) dari representasi `DateTime` untuk sekumpulan tanggal berikutnya yang akan memicu eksekusi job. `count` memiliki nilai default 0, yang mengembalikan array kosong.

> info **Petunjuk** Panggil `toJSDate()` pada objek `DateTime` (tipe [Luxon](https://moment.github.io/luxon/)) untuk mengonversinya menjadi JavaScript `Date` yang setara.

**Buat** cron job baru secara dinamis menggunakan method `SchedulerRegistry#addCronJob`, sebagai berikut:

```typescript
addCronJob(name: string, seconds: string) {
  const job = new CronJob(`${seconds} * * * * *`, () => {
    this.logger.warn(`time (${seconds}) for job ${name} to run!`);
  });

  this.schedulerRegistry.addCronJob(name, job);
  job.start();

  this.logger.warn(
    `job ${name} added for each minute at ${seconds} seconds!`,
  );
}
```

Kode ini menggunakan class `CronJob` dari package `cron` untuk membuat cron job. Konstruktor `CronJob` menerima pola cron (seperti <a href="application/task-scheduling#declarative-cron-jobs">decorator</a> `@Cron()`) sebagai argumen pertamanya, dan callback untuk dieksekusi saat timer cron aktif sebagai argumen keduanya. Method `SchedulerRegistry#addCronJob` menerima dua argumen: nama untuk `CronJob`, dan objek `CronJob` itu sendiri.

> warning **Peringatan** Ingatlah untuk menginjeksikan `SchedulerRegistry` sebelum mengaksesnya. Impor `CronJob` dari package `cron`.

**Hapus** cron job yang diberi nama menggunakan method `SchedulerRegistry#deleteCronJob`, sebagai berikut:

```typescript
deleteCron(name: string) {
  this.schedulerRegistry.deleteCronJob(name);
  this.logger.warn(`job ${name} deleted!`);
}
```

**Cantumkan** semua cron job menggunakan method `SchedulerRegistry#getCronJobs`, sebagai berikut:

```typescript
getCrons() {
  const jobs = this.schedulerRegistry.getCronJobs();
  jobs.forEach((value, key, map) => {
    let next;
    try {
      next = value.nextDate().toJSDate();
    } catch (e) {
      next = 'error: next fire date is in the past!';
    }
    this.logger.log(`job: ${key} -> next: ${next}`);
  });
}
```

Method `getCronJobs()` mengembalikan sebuah `Map`. Kode ini melakukan iterasi pada map tersebut dan memanggil method `nextDate()` dari setiap `CronJob`. Pada API `CronJob`, `nextDate()` melempar exception jika sebuah job sudah berjalan dan tidak memiliki tanggal pemicu di masa mendatang.

#### Interval dinamis

Dapatkan referensi ke sebuah interval dengan method `SchedulerRegistry#getInterval`. Seperti di atas, lakukan inject `SchedulerRegistry` menggunakan constructor injection standar:

```typescript
constructor(private schedulerRegistry: SchedulerRegistry) {}
```

Kemudian gunakan seperti berikut:

```typescript
const interval = this.schedulerRegistry.getInterval('notifications');
clearInterval(interval);
```

**Buat** interval baru secara dinamis menggunakan method `SchedulerRegistry#addInterval`, seperti berikut:

```typescript
addInterval(name: string, milliseconds: number) {
  const callback = () => {
    this.logger.warn(`Interval ${name} executing at time (${milliseconds})!`);
  };

  const interval = setInterval(callback, milliseconds);
  this.schedulerRegistry.addInterval(name, interval);
}
```

Kode ini membuat interval JavaScript standar, lalu meneruskannya ke method `SchedulerRegistry#addInterval`.
Method tersebut menerima dua argumen: nama untuk interval, dan interval itu sendiri.

**Hapus** interval bernama menggunakan method `SchedulerRegistry#deleteInterval`, seperti berikut:

```typescript
deleteInterval(name: string) {
  this.schedulerRegistry.deleteInterval(name);
  this.logger.warn(`Interval ${name} deleted!`);
}
```

**Tampilkan daftar** nama semua interval menggunakan method `SchedulerRegistry#getIntervals`, seperti berikut:

```typescript
getIntervals() {
  const intervals = this.schedulerRegistry.getIntervals();
  intervals.forEach(key => this.logger.log(`Interval: ${key}`));
}
```

#### Timeout dinamis

Dapatkan referensi ke sebuah timeout dengan method `SchedulerRegistry#getTimeout`. Seperti di atas, lakukan inject `SchedulerRegistry` menggunakan constructor injection standar:

```typescript
constructor(private readonly schedulerRegistry: SchedulerRegistry) {}
```

Kemudian gunakan seperti berikut:

```typescript
const timeout = this.schedulerRegistry.getTimeout('notifications');
clearTimeout(timeout);
```

**Buat** timeout baru secara dinamis menggunakan method `SchedulerRegistry#addTimeout`, seperti berikut:

```typescript
addTimeout(name: string, milliseconds: number) {
  const callback = () => {
    this.logger.warn(`Timeout ${name} executing after (${milliseconds})!`);
  };

  const timeout = setTimeout(callback, milliseconds);
  this.schedulerRegistry.addTimeout(name, timeout);
}
```

Kode ini membuat timeout JavaScript standar, lalu meneruskannya ke method `SchedulerRegistry#addTimeout`.
Method tersebut menerima dua argumen: nama untuk timeout, dan timeout itu sendiri.

**Hapus** timeout bernama menggunakan method `SchedulerRegistry#deleteTimeout`, seperti berikut:

```typescript
deleteTimeout(name: string) {
  this.schedulerRegistry.deleteTimeout(name);
  this.logger.warn(`Timeout ${name} deleted!`);
}
```

**Tampilkan daftar** nama semua timeout menggunakan method `SchedulerRegistry#getTimeouts`, seperti berikut:

```typescript
getTimeouts() {
  const timeouts = this.schedulerRegistry.getTimeouts();
  timeouts.forEach(key => this.logger.log(`Timeout: ${key}`));
}
```

#### Menjalankan di beberapa instance

Scheduler menjalankan setiap job di setiap proses aplikasi Anda. Dengan tiga instance di belakang load balancer, sebuah job yang dijadwalkan dengan `@Cron('0 2 * * *')` berjalan tiga kali semalam: tiga ekspor faktur, tiga batch email pengingat.

Untuk menjalankan sebuah job di satu instance per tick, tambahkan `@OnOneInstance()` dari [`@nestjs/locks`](/reliability/locks) di samping decorator `@Cron()`, `@Interval()`, atau `@Timeout()` miliknya:

```typescript
import { Injectable } from '@nestjs/common';
import { OnOneInstance } from '@nestjs/locks';
import { Cron } from '@nestjs/schedule';

@Injectable()
export class InvoicesJob {
  @Cron('0 2 * * *')
  @OnOneInstance({ key: 'invoices:nightly-export' })
  async exportInvoices() {
    // ...
  }
}
```

Instance-instance tersebut berkoordinasi melalui lock store yang mereka bagi bersama, seperti database PostgreSQL atau Redis Anda. Instance pertama yang memicu job mengambil lease atasnya dan terus memperbaruinya selama aktif, sementara instance lainnya melewati tick mereka alih-alih memasukkannya ke antrean. Jika pemiliknya berhenti, instance lain mengambil alih job tersebut pada tick berikutnya. Job yang dapat memakan waktu lebih lama daripada intervalnya juga mendapatkan `@WithoutOverlapping()`, yang melewati tick selama proses sebelumnya masih berjalan. [Distributed locks](/reliability/locks) menunjukkan cara mendaftarkan module dan store tersebut.

#### Mengetahui bahwa cron job benar-benar berjalan

Job terjadwal yang melempar exception adalah masalah yang akan Anda ketahui. Job terjadwal yang secara diam-diam *berhenti dijadwalkan* (proses mengalami crash, container dibatalkan penjadwalannya, atau suatu deploy membawa ekspresi `@Cron()` yang salah ketik) adalah masalah yang tidak diketahui siapa pun sampai laporan yang dihasilkannya hilang.

Inilah mode kegagalan yang menjadi tujuan pemantauan cron, dan [NestJS Observe](https://www.observe.nestjs.com/ 'NestJS Observe') menanganinya tanpa layanan ping pihak ketiga atau URL heartbeat yang harus dipanggil job saat selesai berjalan. Eksekusi terjadwal dilaporkan sebagai **job**, bersama consumer antrean, masing-masing dengan durasi, hasil, dan alasan kegagalannya. Aturan peringatan **job silence** akan aktif ketika job bernama belum melapor dalam toleransi yang Anda tetapkan, mulai dari 2 menit hingga 7 hari: *"beri tahu saya jika `daily-invoices` belum melapor dalam 26 jam terakhir"*.

Dua detail membuat hal ini praktis alih-alih mengganggu. Sebuah scope yang belum pernah melaporkan apa pun tidak akan memicu peringatan, sehingga Anda dapat menambahkan aturan sebelum job dirilis tanpa menerima notifikasi untuk sesuatu yang belum terintegrasi. Selain itu, aturan memiliki jadwal mute berulang, sehingga job yang memang tidak berjalan pada akhir pekan tidak akan membangunkan siapa pun di hari Sabtu.

Handler yang perlu melaporkan progresnya sendiri dapat melakukan inject `TracerService` dan merekam span atau metrik kustom dari dalam eksekusi. Metrik secara khusus tidak terikat pada trace, sehingga dapat dilaporkan baik dari cron job maupun lifecycle hook. Lihat [Instrumentasi manual](/observability/manual-instrumentation) untuk itu, dan bab [Observability](/observability/overview) untuk penyiapannya.

#### Contoh

Contoh yang dapat dijalankan tersedia di [contoh 27-scheduling](https://github.com/nestjs/nest/tree/master/sample/27-scheduling).
