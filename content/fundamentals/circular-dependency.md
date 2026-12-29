### Circular dependency

Circular dependency terjadi ketika dua class saling bergantung satu sama lain. Misalnya, class A membutuhkan class B, dan class B juga membutuhkan class A. Circular dependency dapat muncul di Nest antar module dan antar provider.

Hindari circular dependency sebisa mungkin, tetapi Anda tidak selalu dapat melakukannya. Dalam kasus seperti itu, Nest memungkinkan Anda menyelesaikan circular dependency antar provider dengan dua cara: menggunakan **forward referencing**, atau menggunakan class **ModuleRef** untuk mengambil instance provider dari container DI. Bab ini menjelaskan kedua teknik tersebut, serta cara menyelesaikan circular dependency antar module.

> warning **Peringatan** Circular dependency juga dapat disebabkan oleh penggunaan "barrel files" (berkas `index.ts`) untuk mengelompokkan impor. Hindari barrel files untuk class module dan provider. Secara khusus, jangan gunakan barrel file untuk mengimpor berkas di dalam direktori yang sama dengan barrel file tersebut, misalnya, `cats/cats.controller` tidak boleh mengimpor `cats` untuk mengimpor berkas `cats/cats.service`. Untuk detail lebih lanjut, lihat [issue GitHub ini tentang barrel files dan circular dependency](https://github.com/nestjs/nest/issues/1181#issuecomment-430197191).

#### Forward reference

**Forward reference**, yang dibuat dengan fungsi utilitas `forwardRef()`, memungkinkan Nest mereferensikan class yang belum didefinisikan. Misalnya, jika `CatsService` dan `CommonService` saling bergantung, kedua sisi relasi dapat menggunakan `@Inject()` dan utilitas `forwardRef()` untuk menyelesaikan circular dependency. Jika tidak, Nest tidak akan menginstansiasinya, karena tidak semua metadata penting tersedia. Berikut contohnya:

```typescript
@@filename(cats.service)
@Injectable()
export class CatsService {
  constructor(
    @Inject(forwardRef(() => CommonService))
    private commonService: CommonService,
  ) {}
}
@@switch
@Injectable()
@Dependencies(forwardRef(() => CommonService))
export class CatsService {
  constructor(commonService) {
    this.commonService = commonService;
  }
}
```

> info **Petunjuk** Fungsi `forwardRef()` diimpor dari package `@nestjs/common`.

Itu mencakup satu sisi relasi. Sekarang lakukan hal yang sama pada `CommonService`:

```typescript
@@filename(common.service)
@Injectable()
export class CommonService {
  constructor(
    @Inject(forwardRef(() => CatsService))
    private catsService: CatsService,
  ) {}
}
@@switch
@Injectable()
@Dependencies(forwardRef(() => CatsService))
export class CommonService {
  constructor(catsService) {
    this.catsService = catsService;
  }
}
```

> warning **Peringatan** Urutan instansiasi tidak dapat ditentukan. Pastikan kode Anda tidak bergantung pada constructor mana yang dipanggil lebih dulu. Circular dependency yang bergantung pada provider dengan `Scope.REQUEST` dapat menyebabkan dependency yang undefined. Lihat [issue GitHub ini tentang request-scoped circular dependency](https://github.com/nestjs/nest/issues/5778) untuk informasi lebih lanjut.

> warning **Peringatan** Class dengan dependency constructor `forwardRef()` tidak diinjeksikan sebagai objek tempat constructor-nya dijalankan. Nest menginjeksikan placeholder yang dibuat sebelum constructor dijalankan, lalu menyalin property yang diatur constructor ke dalamnya. Akibatnya, class tersebut tidak dapat menggunakan field `#private`, dan `this` yang ditangkap di dalam constructor-nya (misalnya, di dalam event listener atau timer) merujuk ke objek yang tidak pernah diterima oleh bagian aplikasi lainnya. Hal ini berlaku bahkan ketika `forwardRef()` hanya digunakan untuk mengatasi urutan impor. Circular dependency memiliki keanehan seperti ini dan secara umum merupakan praktik yang buruk, jadi atur ulang kode Anda untuk menghilangkan siklus tersebut sebisa mungkin.

> warning **Peringatan** Dengan provider request-scoped dan [durable](/fundamentals/injection-scopes#durable-providers), jangan membaca class yang memiliki dependency `forwardRef()` di dalam constructor class yang menginjeksikannya. Constructor-nya sendiri mungkin belum dijalankan, sehingga nilai yang disalin darinya di sana bisa bernilai `undefined`, dan provider durable menyimpan salinan tersebut untuk request berikutnya. Baca nilainya saat Anda membutuhkannya sebagai gantinya.

#### Alternatif class ModuleRef

Alternatif untuk `forwardRef()` adalah merefaktor kode Anda dan menggunakan class `ModuleRef` untuk mengambil provider di satu sisi dari relasi yang (jika tidak) bersifat sirkular. Pelajari lebih lanjut mengenai class utilitas `ModuleRef` di bab [module reference](/fundamentals/module-ref).

#### Forward reference module

Untuk menyelesaikan circular dependency antar module, gunakan fungsi utilitas `forwardRef()` yang sama pada kedua sisi asosiasi module. Misalnya:

```typescript
@@filename(common.module)
@Module({
  imports: [forwardRef(() => CatsModule)],
})
export class CommonModule {}
```

Itu mencakup satu sisi relasi. Sekarang lakukan hal yang sama pada `CatsModule`:

```typescript
@@filename(cats.module)
@Module({
  imports: [forwardRef(() => CommonModule)],
})
export class CatsModule {}
```
