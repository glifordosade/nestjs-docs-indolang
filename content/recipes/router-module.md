### Module router

> info **Petunjuk** Bab ini hanya relevan untuk aplikasi berbasis HTTP.

Dalam aplikasi HTTP (misalnya REST API), path route untuk sebuah handler ditentukan dengan menggabungkan prefix (opsional) yang dideklarasikan untuk controller (di dalam decorator `@Controller()`) dan path apa pun yang ditentukan pada decorator method (misalnya `@Get('users')`). Anda dapat mempelajari lebih lanjut tentang hal ini di bagian [routing](/controllers#routing) pada bab controller. Selain itu, Anda dapat menentukan [global prefix](/faq/global-prefix) untuk semua route yang terdaftar di aplikasi Anda, atau mengaktifkan [versioning](/http/versioning).

Dalam beberapa kasus, ada baiknya menentukan prefix pada level module, yang kemudian berlaku untuk semua controller yang terdaftar di dalam module tersebut. Misalnya, bayangkan sebuah aplikasi REST yang mengekspos beberapa endpoint yang digunakan oleh bagian tertentu aplikasi Anda yang disebut "Dashboard". Alih-alih mengulangi prefix `/dashboard` di setiap controller, Anda dapat menggunakan `RouterModule`, sebagai berikut:

```typescript
@Module({
  imports: [
    DashboardModule,
    RouterModule.register([
      {
        path: 'dashboard',
        module: DashboardModule,
      },
    ]),
  ],
})
export class AppModule {}
```

> info **Petunjuk** Class `RouterModule` diekspor dari package `@nestjs/core`.

Anda juga dapat mendefinisikan struktur hierarkis, di mana setiap module memiliki module `children`. Module anak mewarisi prefix induknya. Pada contoh berikut, `AdminModule` didaftarkan sebagai module induk dari `DashboardModule` dan `MetricsModule`:

```typescript
@Module({
  imports: [
    AdminModule,
    DashboardModule,
    MetricsModule,
    RouterModule.register([
      {
        path: 'admin',
        module: AdminModule,
        children: [
          {
            path: 'dashboard',
            module: DashboardModule,
          },
          {
            path: 'metrics',
            module: MetricsModule,
          },
        ],
      },
    ]),
  ],
})
export class AppModule {}
```

> info **Petunjuk** Gunakan fitur ini dengan hati-hati, karena penggunaan yang berlebihan dapat membuat kode sulit dipelihara seiring waktu.

Pada contoh di atas, setiap controller yang terdaftar di dalam `DashboardModule` mendapatkan prefix tambahan `/admin/dashboard`, karena module menggabungkan path secara rekursif dari atas ke bawah, dari induk ke anak. Demikian pula, setiap controller yang didefinisikan di dalam `MetricsModule` mendapatkan prefix tambahan di level module `/admin/metrics`.
