### Aplikasi hibrida

Aplikasi hibrida mendengarkan request dari dua atau lebih sumber yang berbeda. Aplikasi ini dapat menggabungkan server HTTP dengan listener microservice, atau menggabungkan beberapa listener microservice yang berbeda. Method `createMicroservice()` tidak mendukung banyak server, sehingga dalam kasus ini Anda membuat dan menjalankan setiap microservice secara manual. Untuk melakukannya, hubungkan instance `INestMicroservice` ke instance `INestApplication` dengan method `connectMicroservice()`.

```typescript
const app = await NestFactory.create(AppModule);
const microservice = app.connectMicroservice<MicroserviceOptions>({
  transport: Transport.TCP,
});

await app.startAllMicroservices();
await app.listen(3001);
```

> info **Petunjuk** Method `app.listen(port)` menjalankan server HTTP pada port yang ditentukan. Jika aplikasi Anda tidak menangani request HTTP, gunakan method `app.init()` sebagai gantinya.

> warning **Perhatian** Urutan pemanggilan ini sangat penting. Dengan `await app.startAllMicroservices()` terlebih dahulu (seperti di atas), microservice mulai mengonsumsi pesan **sebelum** hook lifecycle aplikasi (seperti `onModuleInit` dan `onApplicationBootstrap`) selesai. Panggil `app.listen()` (atau `app.init()`) sebelum `startAllMicroservices()` jika handler Anda tidak boleh menerima pesan sampai setiap module selesai diinisialisasi sepenuhnya.

Untuk menghubungkan beberapa instance microservice, panggil `connectMicroservice()` satu kali untuk setiap microservice:

```typescript
const app = await NestFactory.create(AppModule);
// microservice #1
const microserviceTcp = app.connectMicroservice<MicroserviceOptions>({
  transport: Transport.TCP,
  options: {
    port: 3002,
  },
});
// microservice #2
const microserviceRedis = app.connectMicroservice<MicroserviceOptions>({
  transport: Transport.REDIS,
  options: {
    host: 'localhost',
    port: 6379,
  },
});

await app.startAllMicroservices();
await app.listen(3001);
```

Dalam aplikasi hibrida dengan beberapa microservice, Anda dapat mengikat `@MessagePattern()` ke satu strategi transport (misalnya, NATS) dengan meneruskan argumen kedua yang mengidentifikasi transport tersebut. Untuk strategi bawaan, ini adalah nilai dari enum `Transport`; untuk [transporter kustom](/microservices/custom-transport), ini adalah simbol `transportId` dari class server-nya.

```typescript
@@filename()
@MessagePattern('time.us.*', Transport.NATS)
getDate(@Payload() data: number[], @Ctx() context: NatsContext) {
  console.log(`Subject: ${context.getSubject()}`); // e.g. "time.us.east"
  return new Date().toLocaleTimeString(...);
}
@MessagePattern({ cmd: 'time.us' }, Transport.TCP)
getTCPDate(@Payload() data: number[]) {
  return new Date().toLocaleTimeString(...);
}
@MessagePattern('topic.time.us', XYZServer.Transport) // XYZServer is a custom transporter
getXYZDate(@Payload() data: number[]) {
  return new Date().toLocaleTimeString(...);
}
@@switch
@Bind(Payload(), Ctx())
@MessagePattern('time.us.*', Transport.NATS)
getDate(data, context) {
  console.log(`Subject: ${context.getSubject()}`); // e.g. "time.us.east"
  return new Date().toLocaleTimeString(...);
}
@Bind(Payload(), Ctx())
@MessagePattern({ cmd: 'time.us' }, Transport.TCP)
getTCPDate(data, context) {
  return new Date().toLocaleTimeString(...);
}

@Bind(Payload())
@MessagePattern('topic.time.us', XYZServer.Transport)
getXYZDate(data) {
  return new Date().toLocaleTimeString(...);
}
```

> info **Petunjuk** `@Payload()`, `@Ctx()`, `Transport`, dan `NatsContext` diimpor dari `@nestjs/microservices`. `XYZServer.Transport` di sini mewakili simbol `transportId` yang diekspos oleh transporter kustom.

#### Berbagi konfigurasi

Secara default, microservice yang terhubung tidak mewarisi pipe, interceptor, guard, dan filter global yang dikonfigurasi untuk aplikasi utama (berbasis HTTP). Hal ini berlaku baik untuk enhancer yang didaftarkan dengan method `useGlobal*()` maupun yang didaftarkan sebagai provider dengan token `APP_PIPE`, `APP_INTERCEPTOR`, `APP_GUARD`, dan `APP_FILTER`.
Untuk mewarisi konfigurasi ini, atur property `inheritAppConfig` pada objek opsi yang diteruskan sebagai argumen kedua dari `connectMicroservice()`:

```typescript
const microservice = app.connectMicroservice<MicroserviceOptions>(
  {
    transport: Transport.TCP,
  },
  { inheritAppConfig: true },
);
```

> info **Petunjuk** Secara default, microservice yang terhubung mendaftarkan handler pesannya segera setelah `connectMicroservice()` dipanggil. Saat Anda menggunakan `inheritAppConfig`, panggil `app.useGlobalPipes()`, `app.useGlobalGuards()`, dan method `useGlobal*()` lainnya **sebelum** `connectMicroservice()`, atau teruskan [`deferInitialization`](#menunda-inisialisasi). Jika tidak, enhancer yang didaftarkan tidak akan berlaku untuk handler microservice tersebut.

#### Menunda inisialisasi

Untuk mendaftarkan enhancer global atau [hook pre-request](/microservices/pre-request-hooks) secara langsung pada instance `INestMicroservice` yang dikembalikan oleh `connectMicroservice()`, teruskan `deferInitialization: true` pada argumen keduanya. Nest kemudian akan melewati pendaftaran listener selama `connectMicroservice()` dan menjalankannya saat Anda memanggil `app.startAllMicroservices()` (atau `microservice.listen()`):

```typescript
const microservice = app.connectMicroservice<MicroserviceOptions>(
  {
    transport: Transport.TCP,
  },
  { deferInitialization: true },
);

microservice.useGlobalPipes(new ValidationPipe());
await app.startAllMicroservices();
```

Tanpa `deferInitialization: true`, memanggil `useGlobalPipes()`, `useGlobalGuards()`, `useGlobalInterceptors()`, `useGlobalFilters()`, atau `registerPreRequestHook()` pada microservice yang dikembalikan akan mencatat peringatan, dan enhancer atau hook tersebut tidak akan berlaku untuk handler microservice.

Anda juga dapat menggabungkan `deferInitialization: true` dengan `inheritAppConfig: true` jika Anda mendaftarkan enhancer global pada `app` setelah `connectMicroservice()` dan sebelum `startAllMicroservices()`.

#### Shutdown

Mulai dari NestJS v12.7, `app.close()` menutup microservice yang terhubung bersamaan dengan server HTTP, tanpa menunggu server HTTP menyelesaikan request yang masih terbuka. Request yang masih berjalan dan mengirim pesan ke salah satu microservice milik aplikasi itu sendiri tidak lagi mendapatkan balasan. Untuk segera menutup koneksi HTTP yang terbuka juga, atur [`forceCloseConnections`](/faq/keep-alive-connections).
