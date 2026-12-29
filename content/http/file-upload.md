### Unggah berkas dan streaming

Bab ini membahas berkas dalam kedua arah: menerima berkas yang diunggah oleh klien, dan [melakukan streaming berkas](#streaming-file) kembali ke klien.

> info **Petunjuk** Untuk layanan unggah lengkap dengan pemeriksaan tipe dan ukuran, penyimpanan S3, kuota, dan tautan kedaluwarsa, ikuti [Membangun layanan unggah berkas di Node.js](/tutorials/file-uploads).

Untuk menangani unggahan berkas, Nest menyediakan module bawaan berdasarkan package middleware [multer](https://github.com/expressjs/multer) untuk Express. Multer menangani data yang dikirim dalam format `multipart/form-data`, yang utamanya digunakan untuk mengunggah berkas dengan HTTP `POST` request. Module ini dapat dikonfigurasi sepenuhnya, sehingga Anda dapat menyesuaikan perilakunya dengan kebutuhan aplikasi Anda.

> warning **Peringatan** Multer tidak dapat memproses data yang tidak berformat `multipart/form-data`.

> info **Petunjuk** Jika aplikasi Anda berjalan di `FastifyAdapter`, interceptor yang sama tersedia dari package `@nestjs/platform-fastify`, yang didukung oleh [@fastify/multipart](https://github.com/fastify/fastify-multipart) alih-alih Multer, dan decorator serta pipe yang dijelaskan di bab ini bekerja tanpa perubahan. Hanya jalur impor yang berubah - lihat bagian [Fastify](/http/file-upload#fastify) di bawah.

> info **Petunjuk** Jika aplikasi Anda berjalan di `NodeAdapter`, impor interceptor dan `MulterModule` dari `@nestjs/platform-node` alih-alih `@nestjs/platform-express`. Keduanya adalah interceptor berbasis Multer yang sama, sehingga semua yang ada di bab ini berlaku tanpa perubahan.

Untuk keamanan tipe, pasang definisi tipe Multer:

```shell
$ npm i -D @types/multer
```

Dengan package ini terpasang, Anda dapat menggunakan tipe `Express.Multer.File` (impor namespace `Express` dengan `import {{ '{' }} Express {{ '}' }} from 'express'`).

#### Contoh dasar

Untuk mengunggah satu berkas, ikatkan interceptor `FileInterceptor()` ke route handler dan ekstrak berkas dari request dengan decorator `@UploadedFile()`.

```typescript
@@filename()
@Post('upload')
@UseInterceptors(FileInterceptor('file'))
uploadFile(@UploadedFile() file: Express.Multer.File) {
  console.log(file);
}
@@switch
@Post('upload')
@UseInterceptors(FileInterceptor('file'))
@Bind(UploadedFile())
uploadFile(file) {
  console.log(file);
}
```

> info **Petunjuk** Decorator `FileInterceptor()` diekspor dari package `@nestjs/platform-express`. Decorator `@UploadedFile()` diekspor dari `@nestjs/common`.

Decorator `FileInterceptor()` menerima dua argumen:

- `fieldName`: nama field formulir HTML yang menampung berkas
- `options`: objek opsional bertipe `MulterOptions`. Ini adalah objek yang sama yang diterima oleh konstruktor Multer (lihat [opsi Multer](https://github.com/expressjs/multer#multeropts)).

> warning **Peringatan** `FileInterceptor()` mungkin tidak kompatibel dengan penyedia cloud pihak ketiga seperti Google Firebase atau lainnya.

#### Validasi berkas

Anda akan sering ingin memvalidasi metadata berkas yang masuk, seperti ukuran berkas atau tipe MIME. Untuk melakukannya, buat sebuah [pipe](/pipes) dan ikatkan ke parameter yang didekorasi dengan `@UploadedFile()`. Contoh berikut mengimplementasikan pipe validasi ukuran berkas dasar:

```typescript
import { PipeTransform, Injectable, ArgumentMetadata } from '@nestjs/common';

@Injectable()
export class FileSizeValidationPipe implements PipeTransform {
  transform(value: any, metadata: ArgumentMetadata) {
    // "value" is an object containing the file's attributes and metadata
    const oneKb = 1000;
    return value.size < oneKb;
  }
}
```

Gunakan bersama dengan `FileInterceptor` sebagai berikut:

```typescript
@Post('file')
@UseInterceptors(FileInterceptor('file'))
uploadFileAndValidate(@UploadedFile(
  new FileSizeValidationPipe(),
  // other pipes can be added here
) file: Express.Multer.File, ) {
  return file;
}
```

Untuk kasus umum, Nest menyediakan pipe bawaan, `ParseFilePipe`, yang juga menstandardisasi cara penambahan validasi berkas baru:

```typescript
@Post('file')
uploadFileAndPassValidation(
  @Body() body: SampleDto,
  @UploadedFile(
    new ParseFilePipe({
      validators: [
        // ... Set of file validator instances here
      ]
    })
  )
  file: Express.Multer.File,
) {
  return {
    body,
    file: file.buffer.toString(),
  };
}
```

`ParseFilePipe` memerlukan array validator berkas untuk dijalankan. Interface validator dijelaskan di bawah. Pipe ini juga menerima dua opsi **opsional**:

<table>
  <tr>
    <td><code>errorHttpStatusCode</code></td>
    <td>Kode status HTTP yang akan dilempar jika <b>ada</b> validator yang gagal. Nilai defaultnya adalah <code>400</code> (BAD REQUEST)</td>
  </tr>
  <tr>
    <td><code>exceptionFactory</code></td>
    <td>Sebuah factory yang menerima pesan error dan mengembalikan error.</td>
  </tr>
</table>

Validator yang digunakan oleh pipe ini dapat berupa implementasi bawaan atau subclass Anda sendiri dari class abstrak `FileValidator`:

```typescript
export abstract class FileValidator<TValidationOptions = Record<string, any>> {
  constructor(protected readonly validationOptions: TValidationOptions) {}

  /**
   * Indicates if this file should be considered valid, according to the options passed in the constructor.
   * @param file the file from the request object
   */
  abstract isValid(file?: any): boolean | Promise<boolean>;

  /**
   * Builds an error message in case the validation fails.
   * @param file the file from the request object
   */
  abstract buildErrorMessage(file: any): string;
}
```

> info **Petunjuk** Method `isValid()` dapat bersifat async. Untuk keamanan tipe, beri tipe `Express.Multer.File` pada parameter `file` saat Anda menggunakan Express (adapter HTTP default).

Sebuah `FileValidator` menerima objek berkas dan memvalidasinya sesuai dengan opsi yang diteruskan ke konstruktornya. Nest menyediakan dua implementasi bawaan:

- `MaxFileSizeValidator` memeriksa bahwa ukuran berkas kurang dari nilai yang diberikan, dalam byte.
- `FileTypeValidator` memeriksa bahwa tipe MIME berkas cocok dengan string atau ekspresi reguler yang diberikan. Secara default, validator ini menentukan tipe MIME dari [magic number](https://www.ibm.com/support/pages/what-magic-number) isi berkas.

Cuplikan berikut menggunakan kedua validator tersebut dengan `ParseFilePipe`:

```typescript
@UploadedFile(
  new ParseFilePipe({
    validators: [
      new MaxFileSizeValidator({ maxSize: 1000 }),
      new FileTypeValidator({ fileType: 'image/jpeg' }),
    ],
  }),
)
file: Express.Multer.File,
```

> warning **Peringatan** `FileTypeValidator` hanya memeriksa bagian awal berkas. Kecuali Anda mengatur `overrideMimeType: true`, yang mengganti `file.mimetype` dengan tipe yang terdeteksi, `file.mimetype` dan `file.originalname` tetap berasal dari klien. Sebuah berkas juga dapat berupa gambar yang valid dan HTML yang valid sekaligus, jadi saat Anda menyajikan unggahan, buat sendiri nama berkasnya dan kirimkan `X-Content-Type-Options: nosniff` (lihat [Penyimpanan berkas](/application/file-storage)).

> info **Petunjuk** Jika daftar validator menjadi panjang, definisikan array tersebut di berkas terpisah dan impor sebagai konstanta bernama, seperti `fileValidators`.

Sebagai alternatif, susun validator dengan class `ParseFilePipeBuilder`. Builder akan menginstansiasi setiap validator untuk Anda, sehingga Anda hanya perlu meneruskan opsinya:

```typescript
@UploadedFile(
  new ParseFilePipeBuilder()
    .addFileTypeValidator({
      fileType: 'jpeg',
    })
    .addMaxSizeValidator({
      maxSize: 1000
    })
    .build({
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY
    }),
)
file: Express.Multer.File,
```

> info **Petunjuk** Berkas bersifat wajib secara default. Untuk menjadikannya opsional, teruskan `fileIsRequired: false` pada opsi method `build()` (di samping `errorHttpStatusCode`).

#### Array berkas

Untuk mengunggah array berkas yang diidentifikasi oleh satu nama field, gunakan decorator `FilesInterceptor()` (perhatikan bentuk jamak **Files** pada namanya). Decorator ini menerima tiga argumen:

- `fieldName`: seperti yang dijelaskan di atas
- `maxCount`: jumlah maksimum berkas opsional yang akan diterima
- `options`: objek `MulterOptions` opsional, seperti yang dijelaskan di atas

Saat menggunakan `FilesInterceptor()`, ekstrak berkas dari `request` dengan decorator `@UploadedFiles()`.

```typescript
@@filename()
@Post('upload')
@UseInterceptors(FilesInterceptor('files'))
uploadFile(@UploadedFiles() files: Array<Express.Multer.File>) {
  console.log(files);
}
@@switch
@Post('upload')
@UseInterceptors(FilesInterceptor('files'))
@Bind(UploadedFiles())
uploadFile(files) {
  console.log(files);
}
```

> info **Petunjuk** Decorator `FilesInterceptor()` diekspor dari package `@nestjs/platform-express`. Decorator `@UploadedFiles()` diekspor dari `@nestjs/common`.

#### Memvalidasi array berkas

Untuk memvalidasi array berkas yang diunggah, teruskan pipe yang dibuat dengan `ParseFilePipeBuilder` ke decorator `@UploadedFiles()`. Validator yang terdaftar akan dijalankan terhadap setiap berkas dalam array.

```typescript
@@filename()
@Post('upload')
@UseInterceptors(FilesInterceptor('files', 5))
uploadFiles(
  @UploadedFiles(
    new ParseFilePipeBuilder()
      .addFileTypeValidator({
        fileType: /^image\/(jpeg|png|gif)$/,
      })
      .addMaxSizeValidator({ maxSize: 5242880 })
      .build({
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
  )
  files: Array<Express.Multer.File>,
) {
  console.log(files);
}
```

#### Beberapa berkas

Untuk mengunggah beberapa berkas dengan nama field yang berbeda, gunakan decorator `FileFieldsInterceptor()`. Decorator ini menerima dua argumen:

- `uploadedFields`: array objek, masing-masing dengan property `name` yang wajib diisi (nama field) dan property `maxCount` opsional
- `options`: objek `MulterOptions` opsional, seperti yang dijelaskan di atas

Saat menggunakan `FileFieldsInterceptor()`, ekstrak berkas dari `request` dengan decorator `@UploadedFiles()`.

```typescript
@@filename()
@Post('upload')
@UseInterceptors(FileFieldsInterceptor([
  { name: 'avatar', maxCount: 1 },
  { name: 'background', maxCount: 1 },
]))
uploadFile(@UploadedFiles() files: { avatar?: Express.Multer.File[], background?: Express.Multer.File[] }) {
  console.log(files);
}
@@switch
@Post('upload')
@Bind(UploadedFiles())
@UseInterceptors(FileFieldsInterceptor([
  { name: 'avatar', maxCount: 1 },
  { name: 'background', maxCount: 1 },
]))
uploadFile(files) {
  console.log(files);
}
```

Untuk memvalidasi berkas-berkas ini, teruskan `ParseFilePipe`, atau pipe yang dibuat dengan `ParseFilePipeBuilder`, ke decorator `@UploadedFiles()`, seperti halnya untuk [array berkas](/http/file-upload#memvalidasi-array-berkas). Validator dijalankan terhadap setiap berkas dari setiap field, sehingga setiap field mendapatkan pemeriksaan yang sama.

#### Berkas apa saja

Untuk menerima berkas dengan nama field apa saja, gunakan decorator `AnyFilesInterceptor()`. Decorator ini menerima objek `options` opsional, seperti yang dijelaskan di atas.

Saat menggunakan `AnyFilesInterceptor()`, ekstrak berkas dari `request` dengan decorator `@UploadedFiles()`.

```typescript
@@filename()
@Post('upload')
@UseInterceptors(AnyFilesInterceptor())
uploadFile(@UploadedFiles() files: Array<Express.Multer.File>) {
  console.log(files);
}
@@switch
@Post('upload')
@Bind(UploadedFiles())
@UseInterceptors(AnyFilesInterceptor())
uploadFile(files) {
  console.log(files);
}
```

#### Tanpa berkas

Untuk menerima `multipart/form-data` tanpa mengizinkan unggahan berkas, gunakan `NoFilesInterceptor`. Interceptor ini menetapkan field multipart sebagai property dari body request. Request yang berisi berkas akan ditolak dengan `BadRequestException`.

```typescript
@Post('upload')
@UseInterceptors(NoFilesInterceptor())
handleMultiPartData(@Body() body) {
  console.log(body)
}
```

#### Opsi default

Anda dapat meneruskan opsi Multer ke setiap file interceptor, seperti yang dijelaskan di atas. Sebagai gantinya, untuk menetapkan opsi default, panggil method statis `register()` saat Anda mengimpor `MulterModule`. Method ini menerima semua [opsi Multer](https://github.com/expressjs/multer#multeropts).

```typescript
MulterModule.register({
  dest: './upload',
});
```

> info **Petunjuk** Class `MulterModule` diekspor dari package `@nestjs/platform-express`.

Opsi yang diteruskan ke file interceptor lebih diutamakan daripada nilai default ini. Mulai dari NestJS v12.0.4, kedua objek `limits` digabungkan kunci demi kunci, sehingga route yang hanya menetapkan `limits.fileSize` tetap mempertahankan nilai default seperti `limits.files`. Jika salah satunya adalah fungsi, `limits` milik interceptor sepenuhnya menggantikan yang default. Mulai dari NestJS v12.5, opsi atau batas route yang bernilai `undefined` atau `null`, seperti nilai konfigurasi yang belum ditetapkan, diabaikan, sehingga nilai dari module tetap dipertahankan. Untuk menghapus batas module pada satu route, atur nilainya ke `Infinity`.

#### Konfigurasi async

Untuk menetapkan opsi `MulterModule` secara async alih-alih statis, gunakan method `registerAsync()`. Seperti kebanyakan dynamic module, method ini mendukung beberapa teknik untuk konfigurasi async.

Salah satu tekniknya adalah dengan menggunakan fungsi factory:

```typescript
MulterModule.registerAsync({
  useFactory: () => ({
    dest: './upload',
  }),
});
```

Seperti [factory provider](/fundamentals/custom-providers#factory-providers-usefactory) lainnya, fungsi factory dapat bersifat `async` dan dapat menyuntikkan dependensi melalui `inject`.

```typescript
MulterModule.registerAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    dest: configService.get<string>('MULTER_DEST'),
  }),
  inject: [ConfigService],
});
```

Sebagai alternatif, Anda dapat mengonfigurasi `MulterModule` menggunakan class alih-alih factory, seperti yang ditunjukkan di bawah:

```typescript
MulterModule.registerAsync({
  useClass: MulterConfigService,
});
```

Konstruksi di atas menginstansiasi `MulterConfigService` di dalam `MulterModule` dan memanggil method `createMulterOptions()` miliknya untuk mendapatkan objek opsi. Agar ini berfungsi, `MulterConfigService` harus mengimplementasikan interface `MulterOptionsFactory`:

```typescript
@Injectable()
class MulterConfigService implements MulterOptionsFactory {
  createMulterOptions(): MulterModuleOptions {
    return {
      dest: './upload',
    };
  }
}
```

Jika Anda ingin menggunakan kembali provider opsi yang sudah ada alih-alih membuat salinan privat di dalam `MulterModule`, gunakan sintaks `useExisting`.

```typescript
MulterModule.registerAsync({
  imports: [ConfigModule],
  useExisting: ConfigService,
});
```

Anda juga dapat meneruskan `extraProviders` ke method `registerAsync()`. Provider ini digabungkan dengan provider milik module.

```typescript
MulterModule.registerAsync({
  imports: [ConfigModule],
  useClass: ConfigService,
  extraProviders: [MyAdditionalProvider],
});
```

Ini berguna saat fungsi factory atau konstruktor class memerlukan dependensi tambahan.

#### Penggunaan memori dan penyimpanan

Secara default, Multer menggunakan mesin penyimpanan dalam memori (`memoryStorage()`): setiap berkas yang diunggah dibaca sepenuhnya ke dalam memori dan diekspos sebagai `Buffer` pada `file.buffer` sebelum route handler Anda berjalan. Ini praktis untuk berkas kecil (avatar atau impor CSV), tetapi setiap unggahan yang sedang berlangsung memakan memori sebesar ukurannya, sehingga berkas besar atau banyak unggahan bersamaan dapat dengan cepat menghabiskan memori proses Anda.

> warning **Peringatan** Multer tidak membatasi ukuran berkas yang diunggah secara default. Saat Anda menyimpan berkas dalam memori, selalu tetapkan `limits.fileSize`.

##### Batas ukuran berkas

Gunakan opsi `limits` untuk menolak berkas yang terlalu besar. Ketika batas terlampaui, Nest merespons dengan error `413 File too large` (untuk `fileSize`) atau `400 Bad Request` (untuk batas lain, seperti `files`) dan route handler tidak dipanggil.

```typescript
@Post('upload')
@UseInterceptors(
  FileInterceptor('file', {
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  }),
)
uploadFile(@UploadedFile() file: Express.Multer.File) {
  console.log(file.size);
}
```

> info **Petunjuk** Berbeda dengan `MaxFileSizeValidator`, yang berjalan setelah seluruh berkas diterima, `limits.fileSize` membuat Multer berhenti menyimpan berkas dan menolak request segera setelah batas tercapai, sehingga berkas berukuran terlalu besar tidak pernah sepenuhnya masuk ke memori atau disk. Lihat [batas Multer](https://github.com/expressjs/multer#limits) untuk daftar lengkap opsinya.

Mulai dari NestJS v12.5, jumlah bagian dalam sebuah request (field teks dan berkas secara bersamaan, `limits.parts`) memiliki nilai default 1000, seperti di Fastify, dan request dengan jumlah lebih dari itu akan ditolak dengan `400 Too many parts`. Ini juga membatasi `limits.fields`, `limits.files`, atau `maxCount` di atas 1000, kecuali `limits.parts` dinaikkan. Atur ke `Infinity` untuk menghapus batas tersebut.

##### Batas nama field

Nama field seperti `user[address][city]` atau `tags[2]` membentuk objek bersarang dan array dalam body request. Dua batas membatasinya: `fieldNestingDepth`, yaitu jumlah tingkat sarang (`a[b][c]` memiliki 2), dan `fieldArrayIndexLimit`, yaitu indeks array tertinggi (`tags[2]` menggunakan indeks 2). Request yang melampaui salah satu dari keduanya akan ditolak dengan response `400 Bad Request`. Nilai defaultnya masing-masing adalah 5 dan 1000 (Multer membiarkannya tanpa batas), sehingga satu request tidak dapat membentuk body yang sangat dalam atau array yang sangat besar. Sebelum NestJS v12.7, nilai default `fieldNestingDepth` adalah 32. Atur batas ke `Infinity` untuk menghapusnya.

##### Penyimpanan disk

Untuk menjaga penggunaan memori tetap konstan tanpa bergantung pada ukuran file, tulis unggahan ke disk dengan engine `diskStorage()`. Multer kemudian melakukan streaming setiap file ke disk saat tiba, dan objek file menyediakan `destination`, `filename`, serta `path` alih-alih `buffer`.

```typescript
import { extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { diskStorage } from 'multer';

@Post('upload')
@UseInterceptors(
  FileInterceptor('file', {
    storage: diskStorage({
      destination: './uploads',
      filename: (req, file, cb) => {
        cb(null, `${randomUUID()}${extname(file.originalname)}`);
      },
    }),
    limits: { fileSize: 1024 * 1024 * 1024 }, // 1 GB
  }),
)
uploadFile(@UploadedFile() file: Express.Multer.File) {
  console.log(file.path);
}
```

> info **Petunjuk** Fungsi `diskStorage()` dan `memoryStorage()` diekspor dari package `multer`. Sebagai cara singkat, teruskan `dest: './uploads'` untuk menyimpan file di disk dengan nama acak. Jika Anda meneruskan fungsi `destination` alih-alih string, Anda bertanggung jawab untuk membuat direktori tersebut.

Untuk menerapkan penyimpanan dan batas yang sama ke setiap file interceptor di dalam sebuah module, tetapkan keduanya sebagai [opsi default](/http/file-upload#opsi-default) atau dengan [konfigurasi async](/http/file-upload#konfigurasi-async).

File yang disimpan di disk tidak dihapus secara otomatis setelah route handler Anda selesai dijalankan. Hapus file tersebut (misalnya dengan `unlink()` dari `fs/promises`) setelah Anda memprosesnya, termasuk saat pemrosesan gagal. Mulai dari NestJS v12.2, jika sebuah pipe menolak request (misalnya, karena validasi `ParseFilePipe` gagal), route handler tidak dijalankan, dan file yang tersimpan akan dihapus setelah error response dikirimkan.

##### Mengirim file ke penyimpanan eksternal

Untuk menyimpan unggahan di S3, Cloudflare R2, atau penyimpanan eksternal lainnya tanpa melakukan buffering di memori atau menulis file sementara, gunakan storage engine yang melakukan streaming setiap file ke tujuannya saat tiba. Package [`@nestjs/storage`](/application/file-storage) menyediakan salah satunya, yaitu `uploadToDisk()`, yang Anda teruskan sebagai opsi `storage` pada `FileInterceptor()`. Lihat [Mengunggah foto produk](/application/file-storage#mengunggah-foto-produk). [Storage engine](https://github.com/expressjs/multer/blob/main/StorageEngine.md) Multer lainnya bekerja dengan cara yang sama.

> info **Petunjuk** Pada `FastifyAdapter`, Anda juga dapat menerima file sebagai stream di dalam route handler dengan `FileStreamInterceptor()`. Lihat [Unggahan streaming](/http/file-upload#unggahan-streaming).

#### Fastify

Mulai dari NestJS v12.1, aplikasi yang berjalan di `FastifyAdapter` (lihat [Adapter Fastify](/http/performance#fastify-adapter)) dapat menangani unggahan file dengan API yang sama, didukung oleh plugin [@fastify/multipart](https://github.com/fastify/fastify-multipart) alih-alih Multer. Interceptor yang dijelaskan dalam bab ini menerima argumen dan opsi yang sama, mengisi request dengan cara yang sama, dan gagal dengan error response yang sama, sementara `@UploadedFile()`, `@UploadedFiles()`, `ParseFilePipe`, `ParseFilePipeBuilder`, serta validator file bawaan bekerja tanpa perubahan.

Pertama, instal plugin tersebut:

```bash
$ npm i @fastify/multipart
```

Tidak perlu mendaftarkannya: `FastifyAdapter` mendaftarkan plugin secara otomatis segera setelah aplikasi Anda menggunakan salah satu interceptor unggahan (pada aplikasi yang tidak menggunakannya, plugin ini tidak didaftarkan sama sekali). Jika package tersebut belum terinstal, aplikasi akan gagal dijalankan dengan pesan error yang menyebutkan namanya.

Selanjutnya, impor interceptor dari `@nestjs/platform-fastify/multipart` alih-alih `@nestjs/platform-express`. Bagian lain dari controller tetap sama, kecuali file diberi tipe `UploadedMultipartFile`:

```typescript
import {
  Controller,
  FileTypeValidator,
  MaxFileSizeValidator,
  ParseFilePipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  FileInterceptor,
  type UploadedMultipartFile,
} from '@nestjs/platform-fastify/multipart';

@Controller('files')
export class FilesController {
  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  uploadFile(
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: 1000 }),
          new FileTypeValidator({ fileType: 'image/png' }),
        ],
      }),
    )
    file: UploadedMultipartFile,
  ) {
    console.log(file);
  }
}
```

> info **Petunjuk** Semua yang diekspor dari `@nestjs/platform-fastify/multipart` juga diekspor ulang dari root package `@nestjs/platform-fastify`. Interceptor ini hanya bekerja dengan `FastifyAdapter`: dengan `ExpressAdapter`, aplikasi akan gagal dijalankan, jadi tetaplah mengimpornya dari `@nestjs/platform-express` di sana.

Tabel di bawah ini memetakan API Express ke padanannya di Fastify:

| `@nestjs/platform-express`                                                                                            | `@nestjs/platform-fastify/multipart`                                                              |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `FileInterceptor()`, `FilesInterceptor()`, `FileFieldsInterceptor()`, `AnyFilesInterceptor()`, `NoFilesInterceptor()` | Nama, argumen, dan opsi yang sama                                                                 |
| `MulterOptions`                                                                                                       | `MultipartOptions`                                                                                |
| `MulterModule`, `MulterOptionsFactory`, `createMulterOptions()`                                                       | `MultipartModule`, `MultipartOptionsFactory`, `createMultipartOptions()`                          |
| `Express.Multer.File`                                                                                                 | `UploadedMultipartFile`                                                                           |
| `memoryStorage()` dan `diskStorage()` dari package `multer`                                                           | `memoryStorage()` dan `diskStorage()`                                                             |
| -                                                                                                                     | `FileStreamInterceptor()` (lihat [Unggahan streaming](/http/file-upload#unggahan-streaming))       |

Opsi interceptor adalah opsi yang diterima Multer: `dest`, `storage`, `limits` (berupa objek, atau fungsi yang menerima request dan mengembalikan sebuah objek), `fileFilter`, `preservePath`, dan `defParamCharset`. File yang diunggah disediakan sebagai `req.file` atau `req.files` dan field teks sebagai `req.body`, persis seperti pada Multer. `UploadedMultipartFile` memiliki bentuk yang sama dengan `Express.Multer.File`, sehingga Anda tidak memerlukan package `@types/multer`.

`MultipartModule` menetapkan opsi default untuk interceptor unggahan pada module yang mengimpornya, sama seperti `MulterModule`. Method `registerAsync()` miliknya menerima `useFactory` (dengan `imports` dan `inject`), `useClass`, dan `useExisting`.

```typescript
MultipartModule.register({
  dest: './upload',
});
```

##### Penyimpanan

Seperti halnya Multer, file disimpan di memori (di `file.buffer`) kecuali Anda menetapkan opsi `dest` atau `storage`. `dest` menulis setiap file ke folder yang ditentukan dengan nama acak, dan fungsi `diskStorage()` memungkinkan Anda memilih folder dan nama file. Penyimpanan disk menetapkan `destination`, `filename`, dan `path` pada file alih-alih `buffer`.

```typescript
import {
  diskStorage,
  FileInterceptor,
  type UploadedMultipartFile,
} from '@nestjs/platform-fastify/multipart';

@Post('upload')
@UseInterceptors(
  FileInterceptor('file', {
    storage: diskStorage({
      destination: './uploads',
      filename: (req, file, callback) =>
        callback(null, `${Date.now()}-${file.originalname}`),
    }),
  }),
)
uploadFile(@UploadedFile() file: UploadedMultipartFile) {
  console.log(file.path);
}
```

Storage engine mengikuti kontrak storage engine Multer (`_handleFile()` dan `_removeFile()`), sehingga `multer.diskStorage()` milik Multer sendiri dan storage engine Multer pihak ketiga dapat diteruskan sebagai `storage` tanpa perubahan.

##### Batasan

`@fastify/multipart` menerapkan default ukuran file yang lebih ketat daripada Multer. Kecuali dikonfigurasi lain, ukuran file maksimum (`fileSize`) adalah `bodyLimit` Fastify (1 MiB secara default), sedangkan Multer tidak membatasinya. Jumlah maksimum bagian (`parts`) adalah 1000, sama seperti Multer sejak NestJS v12.5. File yang lebih besar akan ditolak dengan response `413 File too large`. Anda dapat menaikkan batas-batas ini:

- untuk satu route, dengan opsi `limits` pada interceptor
- untuk satu module, dengan `MultipartModule.register()` atau `registerAsync()`
- untuk seluruh aplikasi, dengan opsi `multipart` pada `FastifyAdapter`, yang meneruskan opsi ke plugin itu sendiri:

```typescript
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter({
    multipart: { limits: { fileSize: 10 * 1024 * 1024 } },
  }),
);
```

Batas yang ditetapkan pada sebuah route digabungkan di atas batas yang ditetapkan dengan `MultipartModule` kunci demi kunci, dan keduanya digabungkan di atas batas tingkat aplikasi. Pengecualiannya adalah `fieldNameSize`, `fieldNestingDepth`, `fieldArrayIndexLimit`, dan `jsonFieldsSize`, yang tidak dibaca oleh interceptor dari opsi plugin - tetapkan opsi-opsi tersebut pada route atau dengan `MultipartModule`.

Field teks yang dikirim dengan content type `application/json` tiba dalam keadaan sudah di-parse (lihat [Perbedaan dari Multer](/http/file-upload#perbedaan-dari-multer)). Mulai dari NestJS v12.5, teks JSON dari field tersebut dibatasi hingga total 1 MiB per request (sama seperti `bodyLimit` default Fastify), dan request yang melebihinya akan ditolak dengan `400 JSON field values too large`. Naikkan batas ini dengan `limits.jsonFieldsSize`, atau tetapkan ke `Infinity` untuk menghapus batas.

##### Pendaftaran plugin

Opsi `multipart` pada `FastifyAdapter` mengontrol bagaimana plugin `@fastify/multipart` didaftarkan:

- tidak ditetapkan (default): adapter mendaftarkan plugin saat interceptor unggahan digunakan, kecuali plugin sudah didaftarkan sebelumnya
- objek opsi (`FastifyMultipartOptions`, misalnya `limits`): adapter mendaftarkan plugin dengan opsi ini saat aplikasi diinisialisasi
- `true`: sama seperti di atas, dengan opsi default plugin
- `false`: adapter tidak pernah mendaftarkan plugin, untuk aplikasi yang mendaftarkannya sendiri atau mem-parse request multipart dengan library lain (interceptor unggahan tetap memerlukan `@fastify/multipart`, dan aplikasi gagal dijalankan jika plugin tidak didaftarkan)

Tetapkan opsi ke `true` (atau teruskan objek opsi) ketika interceptor unggahan diinstansiasi di luar sistem dependency injection, misalnya `new (FileInterceptor('file'))()` yang diteruskan ke `app.useGlobalInterceptors()`, karena hal tersebut tidak memicu pendaftaran otomatis. Hal yang sama berlaku ketika interceptor unggahan hanya digunakan di [lazy-loaded module](/fundamentals/lazy-loading-modules) yang dimuat setelah aplikasi dijalankan, karena plugin tidak lagi dapat didaftarkan pada titik tersebut.

Jika Anda lebih memilih mendaftarkan plugin sendiri, teruskan ke `app.register()`, baik sebelum maupun sesudah `app.init()`. Adapter akan mengambil alih pendaftaran ini, sehingga plugin hanya didaftarkan sekali, dan opsi Anda lebih diprioritaskan dibandingkan opsi yang diteruskan melalui opsi `multipart`:

```typescript
import multipart from '@fastify/multipart';

const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter(),
);
await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });
```

> warning **Peringatan** Mendaftarkan `@fastify/multipart` secara langsung pada instance Fastify (`app.getHttpAdapter().getInstance().register(multipart)`), atau meneruskan `import()` dinamis dari plugin tersebut ke `app.register()`, hanya berfungsi sebelum `app.init()` (yang dipanggil oleh `app.listen()` untuk Anda). Setelah itu, adapter sudah mendaftarkan plugin untuk interceptor unggahan Anda, dan Fastify akan gagal dengan error `FST_ERR_DEC_ALREADY_PRESENT`. Gunakan `app.register(multipart)` atau opsi `multipart` sebagai gantinya, atau tetapkan opsi ke `false` untuk mengelola plugin sendiri.

##### Unggahan streaming

Interceptor yang dijelaskan sejauh ini menyimpan setiap file (di memori atau di disk) sebelum route handler dijalankan. Untuk memproses file saat tiba sebagai gantinya, misalnya untuk menyalurkan unggahan besar ke tujuan akhirnya, gunakan `FileStreamInterceptor()`, yang hanya tersedia di Fastify. Interceptor ini menerima nama field yang menyimpan file dan objek opsi opsional (sama seperti untuk interceptor lainnya, kecuali `dest` dan `storage`), lalu menyerahkan file dengan property `stream` sebagai pengganti `buffer` ke route handler:

```typescript
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  FileStreamInterceptor,
  MultipartFileStream,
} from '@nestjs/platform-fastify/multipart';

@Post('upload')
@UseInterceptors(
  FileStreamInterceptor('file', { limits: { fileSize: 1024 * 1024 * 1024 } }),
)
async uploadFile(@UploadedFile() file: MultipartFileStream, @Body() body) {
  const path = join('uploads', randomUUID());
  await pipeline(file.stream, createWriteStream(path));
  return { originalname: file.originalname, path, body };
}
```

Karena file tidak pernah di-buffer, beberapa aturan berlaku:

- Field teks harus mendahului file di dalam formulir. Field yang dikirim sebelumnya tersedia di `req.body` (`@Body()`), sedangkan bagian yang mengikuti file tidak di-parse.
- Hanya satu file yang diterima, pada field yang diberikan. File pada field lain akan menggagalkan request dengan response `400 Unexpected file field`.
- Ukuran file tidak diketahui sebelumnya, sehingga `MaxFileSizeValidator` tidak berlaku, begitu juga pemeriksaan magic number pada `FileTypeValidator` (atur opsi `skipMagicNumbersValidation` menjadi `true` untuk hanya membandingkan mime type yang diberikan oleh client). Batas `fileSize` tetap diberlakukan: begitu terlampaui, stream akan menghasilkan error `PayloadTooLargeException`.
- Apa pun yang tidak dibaca oleh route handler akan dibuang sebelum response dikirim, sehingga client dapat menyelesaikan unggahan. Ketika handler mengembalikan `StreamableFile` (yang mungkin merupakan unggahan itu sendiri), sisa unggahan akan dibuang setelah response dikirim. Oleh karena itu, handler yang merespons dengan `StreamableFile` selain unggahan tersebut sebaiknya membaca unggahan terlebih dahulu - jika tidak, client yang masih mengunggah melalui koneksi yang tidak kept alive dapat gagal dengan error `EPIPE` atau `ECONNRESET`.

##### Perbedaan dari Multer

Selain [batas default](/http/file-upload#batasan), interceptor Fastify berbeda dari Multer dalam beberapa hal berikut:

- Field teks dengan ukuran tepat `fieldSize` byte diterima, sedangkan Multer menolaknya.
- Nama field yang dapat mencemari prototype (`constructor`, atau nama dengan segmen `__proto__`, `constructor`, atau `prototype`, seperti `user[constructor]`) akan menggagalkan request dengan response `400 Invalid field name`. Multer menerimanya.
- Field teks yang dikirim dengan header `Content-Type: application/json` diterima dalam bentuk yang sudah di-parse, dan JSON yang tidak valid akan menggagalkan request dengan response `400` (fitur `@fastify/multipart`). Baris header bagian yang tidak sesuai format diabaikan, sedangkan Multer menggagalkan request dengan response `400`.
- Fungsi `fileFilter` dan storage engine menerima request Fastify alih-alih request Express.
- Opsi plugin `attachFieldsToBody` tidak didukung, karena opsi tersebut mengonsumsi request body sebelum interceptor berjalan.
- Opsi Multer `highWaterMark`, `fileHwm`, `defCharset`, dan `streamHandler` tidak didukung oleh interceptor.

#### Contoh

Contoh unggahan file yang berfungsi tersedia [di sini](https://github.com/nestjs/nest/tree/master/sample/29-file-upload).

#### Streaming file

Untuk mengirim file dari route handler, Anda dapat menyalurkan (pipe) sebuah stream ke dalam objek response:

```typescript
@Controller('file')
export class FileController {
  @Get()
  getFile(@Res() res: Response) {
    const file = createReadStream(join(process.cwd(), 'package.json'));
    file.pipe(res);
  }
}
```

Dengan pendekatan ini, handler mengambil alih response, sehingga logika [interceptor](/interceptors) pasca-controller tidak lagi berjalan. Sebagai gantinya, kembalikan instance `StreamableFile`, dan Nest akan menyalurkannya ke dalam response untuk Anda. Untuk konten yang bukan file, seperti token dari LLM, lihat [Streaming response](/http/streaming-responses).

> info **Catatan** Streaming file berlaku untuk **aplikasi HTTP**. Contoh di bawah ini tidak berlaku untuk aplikasi GraphQL atau microservice.

##### Class StreamableFile

`StreamableFile` menyimpan konten yang akan dikirim. Constructor-nya menerima stream `Readable` atau `Uint8Array` (termasuk `Buffer`). Contoh berikut mengembalikan file `package.json` alih-alih response JSON. Pendekatan yang sama berlaku untuk gambar, dokumen, dan jenis file lainnya:

```typescript
import { Controller, Get, StreamableFile } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';

@Controller('file')
export class FileController {
  @Get()
  getFile(): StreamableFile {
    const file = createReadStream(join(process.cwd(), 'package.json'));
    return new StreamableFile(file);
  }
}
```

> info **Petunjuk** Class `StreamableFile` diekspor dari package `@nestjs/common`.

Baik `ClassSerializerInterceptor` maupun `StandardSchemaSerializerInterceptor` tidak melakukan [serialisasi](/application/serialization) terhadap response `StreamableFile`.

##### Header response

Secara default, header response `Content-Type` adalah `application/octet-stream`. Untuk mengubahnya, dan untuk mengatur header `Content-Disposition` serta `Content-Length`, teruskan opsi `type`, `disposition`, dan `length` ke constructor `StreamableFile`:

```typescript
@Get()
getFile(): StreamableFile {
  const file = createReadStream(join(process.cwd(), 'package.json'));
  return new StreamableFile(file, {
    type: 'application/json',
    disposition: 'attachment; filename="package.json"',
  });
}
```

Jika konten berupa `Uint8Array`, nilai default `length` adalah ukurannya. Untuk stream, atur `length` sendiri jika Anda mengetahui ukurannya sebelumnya.

Header dengan nilai statis juga dapat diatur menggunakan decorator [`@Header()`](/controllers#header-response):

```typescript
@Get()
@Header('Content-Type', 'application/json')
@Header('Content-Disposition', 'attachment; filename="package.json"')
getFile(): StreamableFile {
  const file = createReadStream(join(process.cwd(), 'package.json'));
  return new StreamableFile(file);
}
```

Untuk menghitung header saat runtime, inject objek response dengan `passthrough` diaktifkan, sehingga Nest tetap mengirim `StreamableFile` yang dikembalikan:

```typescript
import type { Response } from 'express';

@Get()
getFile(@Res({ passthrough: true }) res: Response): StreamableFile {
  const file = createReadStream(join(process.cwd(), 'package.json'));
  res.set({
    'Content-Type': 'application/json',
    'Content-Disposition': 'attachment; filename="package.json"',
  });
  return new StreamableFile(file);
}
```

##### Error stream

Dengan adapter Express, jika stream memancarkan error sebelum data apa pun dikirim, client akan menerima response `400 Bad Request`, dan error tersebut akan dicatat ke log. Mulai dari NestJS v12.2, body response tidak lagi berisi pesan error, yang mungkin menyertakan path file. Jika data sudah dikirim, response akan diakhiri. Untuk menyesuaikan perilaku ini, teruskan handler ke method `setErrorHandler()`:

```typescript
@Get()
getReport(): StreamableFile {
  const file = createReadStream(join(process.cwd(), 'report.pdf'));
  return new StreamableFile(file).setErrorHandler((err, res) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    res.statusCode = 404;
    res.send('Report not found');
  });
}
```

Method `setErrorLogger()` menggantikan fungsi yang mencatat error: baik error yang ditangani oleh error handler default maupun error yang dipancarkan oleh response stream saat file sedang ditulis ke dalamnya.

> info **Catatan** Error handler dan error logger berlaku untuk adapter Express dan Node. Dengan adapter Fastify, error stream ditangani oleh [layer exception](/exception-filters), sehingga secara default client menerima response `500 Internal Server Error`.

##### Dukungan lintas platform

Fastify dapat mengirim stream tanpa `stream.pipe(res)`, sehingga dengan Fastify class `StreamableFile` tidak mutlak diperlukan. Namun, Nest mendukung `StreamableFile` di kedua platform, sehingga kode yang mengembalikannya tetap berjalan tanpa perubahan jika Anda beralih antara Express dan Fastify.
