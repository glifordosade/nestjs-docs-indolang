### Lifecycle request

Aplikasi Nest menangani request dan menghasilkan response dalam suatu urutan yang disebut **lifecycle request**. Dengan adanya middleware, pipe, guard, dan interceptor, pelacakan tempat bagian kode tertentu dijalankan selama lifecycle request dapat menjadi tantangan, terutama saat komponen global, tingkat controller, dan tingkat route digabungkan. Secara umum, sebuah request mengalir melalui middleware, lalu guard, lalu interceptor, lalu pipe, dan akhirnya kembali melalui interceptor pada jalur balik (saat response dihasilkan).

#### Middleware

Middleware berjalan dalam urutan tertentu. Pertama, Nest menjalankan middleware yang terikat secara global (seperti middleware yang diikat dengan `app.use()`), lalu menjalankan [middleware yang terikat pada module](/middleware), yang dicocokkan berdasarkan path. Middleware berjalan secara berurutan sesuai urutan pengikatannya, sama seperti middleware di Express. Untuk middleware yang diikat pada module berbeda, middleware dari module global (yang diberi decorator `@Global()`) berjalan lebih dulu, kemudian middleware yang diikat pada root module, diikuti middleware dari module lainnya, diurutkan berdasarkan jaraknya dari root module dalam import graph.

#### Guard

Eksekusi guard dimulai dari guard global, berlanjut ke guard controller, dan diakhiri dengan guard route. Seperti halnya middleware, guard berjalan sesuai urutan pengikatannya. Sebagai contoh:

```typescript
@UseGuards(Guard1, Guard2)
@Controller('cats')
export class CatsController {
  constructor(private catsService: CatsService) {}

  @UseGuards(Guard3)
  @Get()
  getCats(): Cats[] {
    return this.catsService.getCats();
  }
}
```

`Guard1` akan dieksekusi sebelum `Guard2` dan keduanya akan dieksekusi sebelum `Guard3`.

> info **Petunjuk** "Global", "controller", dan "route" merujuk pada tempat guard (atau komponen lain) diikat. Komponen yang didaftarkan dengan `app.useGlobalGuards()` (atau method serupa), atau disediakan melalui module dengan token `APP_GUARD` (atau token serupa), terikat secara global. Jika tidak, komponen tersebut terikat pada controller apabila decorator mendahului class controller, atau pada route apabila decorator mendahului route handler.

#### Interceptor

Interceptor sebagian besar mengikuti pola yang sama seperti guard, dengan satu perbedaan: karena interceptor mengembalikan [RxJS Observable](https://github.com/ReactiveX/rxjs), observable tersebut diselesaikan dengan cara first-in, last-out. Request masuk melalui urutan standar global, controller, route, tetapi sisi response (yaitu setelah route handler mengembalikan nilai) diselesaikan dari route ke controller ke global. Selain itu, setiap error yang dilempar oleh pipe, controller, atau service dapat dibaca di operator `catchError` milik interceptor.

#### Pipe

Pipe mengikuti urutan standar global, controller, route, dan pipe yang diteruskan ke `@UsePipes()` berjalan secara first in, first out. Namun, pada tingkat parameter route, saat beberapa parameter memiliki pipe, pipe memproses parameter terakhir terlebih dahulu dan parameter pertama paling akhir. Hal ini juga berlaku untuk pipe tingkat route dan tingkat controller. Sebagai contoh, perhatikan controller berikut:

```typescript
@UsePipes(GeneralValidationPipe)
@Controller('cats')
export class CatsController {
  constructor(private catsService: CatsService) {}

  @UsePipes(RouteSpecificPipe)
  @Patch(':id')
  updateCat(
    @Body() body: UpdateCatDTO,
    @Param() params: UpdateCatParams,
    @Query() query: UpdateCatQuery,
  ) {
    return this.catsService.updateCat(body, params, query);
  }
}
```

Di sini, `GeneralValidationPipe` berjalan untuk objek `query`, lalu `params`, dan lalu `body` sebelum beralih ke `RouteSpecificPipe`, yang mengikuti urutan yang sama. Pipe khusus parameter mana pun akan berjalan (sekali lagi, dari parameter terakhir ke yang pertama) setelah pipe tingkat controller dan tingkat route.

#### Filter

Filter adalah satu-satunya komponen yang tidak diselesaikan dari global terlebih dahulu. Sebaliknya, filter diselesaikan dari tingkat terendah yang memungkinkan: Nest memeriksa filter yang terikat pada route terlebih dahulu, lalu filter tingkat controller, dan terakhir filter global. Exception tidak dapat diteruskan dari satu filter ke filter lain; jika filter tingkat route menangkap exception tersebut, filter tingkat controller atau global tidak dapat menangkap exception yang sama. Untuk mencapai efek serupa, gunakan pewarisan (inheritance) antar filter.

> info **Petunjuk** Filter hanya berjalan ketika terjadi exception yang tidak tertangkap selama pemrosesan request. Exception yang Anda tangkap sendiri (misalnya dengan `try/catch`) tidak memicu exception filter. Begitu exception yang tidak tertangkap ditemui, sisa lifecycle dilewati dan request langsung masuk ke filter. Exception yang dilempar dari [middleware](/middleware#error-handling) juga ditangani oleh lapisan exception, tetapi hanya exception filter **global** yang berlaku, karena middleware berjalan sebelum route handler dipilih.

#### Ringkasan

Secara umum, lifecycle request terlihat seperti ini:

1. Request masuk
2. Middleware
   - 2.1. Middleware yang terikat secara global
   - 2.2. Middleware yang terikat pada module
3. Guard
   - 3.1 Guard global
   - 3.2 Guard controller
   - 3.3 Guard route
4. Interceptor (pra-controller)
   - 4.1 Interceptor global
   - 4.2 Interceptor controller
   - 4.3 Interceptor route
5. Pipe
   - 5.1 Pipe global
   - 5.2 Pipe controller
   - 5.3 Pipe route
   - 5.4 Pipe parameter route
6. Controller (method handler)
7. Service (jika ada)
8. Interceptor (pasca-request)
   - 8.1 Interceptor route
   - 8.2 Interceptor controller
   - 8.3 Interceptor global
9. Exception filter
   - 9.1 Filter route
   - 9.2 Filter controller
   - 9.3 Filter global
10. Response server
