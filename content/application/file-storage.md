### Penyimpanan file

`@nestjs/storage` menyimpan file pada disk bernama (folder lokal, S3, atau penyimpanan yang kompatibel dengan S3 seperti R2) melalui satu API, dengan URL publik dan URL bertanda tangan (signed URL).

> info **Petunjuk** Untuk layanan upload lengkap yang dibangun dengan package ini, ikuti [Membangun layanan upload file di Node.js](/tutorials/file-uploads).

Sebuah toko online makanan dan perlengkapan kucing menyimpan tiga jenis file. Foto produk diunggah oleh staf dan ditampilkan kepada semua orang. Invoice adalah file PDF yang hanya boleh diunduh oleh pelanggan yang membayar. Lalu tim gudang memotret produk dengan aplikasi mobile toko, yang mengunggah foto berukuran besar yang tidak seharusnya melewati API pesanan.

Pada tahap development, semua ini sebaiknya berjalan dari sebuah folder di laptop. Pada production, file disimpan ke S3 atau Cloudflare R2, karena API berjalan pada beberapa instance dan tidak satu pun memiliki disk yang tahan lama. Kode yang menyimpan dan menyajikan file harus sama di keduanya.

`@nestjs/storage` memberi nama pada setiap tempat file disimpan, yaitu **disk**, serta satu API untuk semuanya: `put()`, `get()`, `list()`, `delete()`, URL publik, dan signed URL. Package ini menyertakan disk lokal, disk S3 yang bekerja dengan AWS S3 dan penyimpanan yang kompatibel dengan S3 (Cloudflare R2, MinIO, Backblaze B2), serta disk in-memory untuk pengujian. Package ini berkomunikasi dengan S3 melalui `fetch`, tanpa AWS SDK, dan hanya bergantung pada `@nestjs/common` dan `@nestjs/core`.

Package ini tidak mem-parsing upload. multer pada Express dan `@nestjs/platform-fastify/multipart` pada Fastify tetap menangani hal itu, dengan `FileInterceptor()` seperti biasa. Package ini adalah tempat file berakhir: ia menyediakan storage engine yang men-stream setiap upload langsung ke sebuah disk.

Dalam tutorial ini, Anda akan:

- mengonfigurasi disk publik untuk foto dan disk privat untuk yang lainnya,
- men-stream upload foto ke disk photos, dengan tipe dan ukuran diperiksa sebelum apa pun ditulis,
- menyimpan invoice secara privat dan membagikan tautan unduhan yang kedaluwarsa setelah lima menit,
- membiarkan aplikasi mobile mengunggah foto langsung ke storage, dengan signed upload URL,
- beralih dari disk lokal ke S3 atau R2 hanya dengan konfigurasi,
- mengunggah video besar ke S3 secara bertahap, yang tetap aman jika koneksi terputus,
- menguji semuanya dengan disk in-memory.

#### Instalasi

Untuk memulai, instal dependensi yang diperlukan:

```bash
$ npm i --save @nestjs/storage @nestjs/config
```

#### Mengonfigurasi disk

Aplikasi membutuhkan dua disk. `photos` menyimpan foto produk, yang boleh dilihat siapa pun, sehingga memiliki URL publik. `private` menyimpan invoice dan upload yang belum diperiksa, dan hanya dapat diakses melalui signed URL. Memisahkan file publik dan privat pada disk berbeda (bucket terpisah, pada production) berarti sebuah file tidak akan menjadi publik secara tidak sengaja.

Mulailah dengan konfigurasi, yaitu [berkas konfigurasi kustom](/application/configuration#berkas-konfigurasi-kustom) untuk `@nestjs/config`. `STORAGE_DRIVER` akan memilih disk lokal atau S3 [pada production](/application/file-storage#gunakan-s3-atau-r2-di-production); sampai saat itu, semuanya lokal:

```typescript
@@filename(config/configuration)
export default () => ({
  appUrl: process.env.APP_URL ?? 'http://localhost:3000',
  storage: {
    // 'local' in development, 's3' in production (AWS S3, Cloudflare R2, MinIO...)
    driver: process.env.STORAGE_DRIVER ?? 'local',
    root: process.env.STORAGE_ROOT ?? 'storage',
    signingKey: process.env.STORAGE_SIGNING_KEY,
    s3: {
      endpoint: process.env.S3_ENDPOINT,
      region: process.env.S3_REGION ?? 'auto',
      photosBucket: process.env.S3_PHOTOS_BUCKET ?? 'store-photos',
      privateBucket: process.env.S3_PRIVATE_BUCKET ?? 'store-private',
      photosUrl: process.env.PHOTOS_CDN_URL,
    },
  },
});
```

Disk dibangun dari konfigurasi tersebut oleh sebuah factory function:

```typescript
@@filename(storage/storage.config)
import { ConfigService } from '@nestjs/config';
import { LocalDisk, type StorageModuleOptions } from '@nestjs/storage';

export function createStorageOptions(config: ConfigService): StorageModuleOptions {
  const appUrl = config.getOrThrow<string>('appUrl');
  const root = config.getOrThrow<string>('storage.root');
  return {
    default: 'private',
    disks: {
      // Product photos: public, served by the app in development
      photos: new LocalDisk({ root: `${root}/photos`, publicUrl: `${appUrl}/photos` }),
      // Invoices and uploads in progress: only reachable through signed URLs
      private: new LocalDisk({
        root: `${root}/private`,
        signedUrls: {
          baseUrl: `${appUrl}/files`,
          keys: [config.getOrThrow<string>('storage.signingKey')],
        },
      }),
    },
  };
}
```

`LocalDisk` menyimpan file dalam sebuah direktori, yang dibuatnya saat startup. `publicUrl` adalah lokasi file dapat diambil secara publik: `url(key)` milik disk photos mengembalikan URL di bawahnya. Pada development, aplikasi sendiri yang akan menyajikan path tersebut (lihat [Mengunggah foto produk](/application/file-storage#mengunggah-foto-produk)); pada production, CDN yang melakukannya.

Direktori lokal tidak dapat menghasilkan signed URL seperti S3, sehingga disk private menandatangani sendiri: dengan `signedUrls`, `signedUrl()` miliknya mengembalikan URL di bawah `baseUrl`, ditandatangani dengan HMAC-SHA256, yang diverifikasi dan disajikan oleh aplikasi (lihat [Menyajikan signed URL pada development](/application/file-storage#menyajikan-signed-url-saat-development)). `keys` menerima satu atau lebih key. Yang pertama digunakan untuk menandatangani, dan semuanya digunakan untuk memverifikasi, sehingga Anda dapat merotasi key dengan menaruh key baru di urutan pertama dan menghapus key lama setelah tautan yang ditandatanganinya kedaluwarsa. Sebuah key harus memiliki minimal 32 karakter.

Daftarkan module dengan `forRootAsync()`, agar factory dapat membaca `ConfigService`:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { StorageModule } from '@nestjs/storage';
import configuration from './config/configuration.js';
import { createStorageOptions } from './storage/storage.config.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createStorageOptions,
    }),
  ],
})
export class AppModule {}
```

`StorageModule` bersifat global. Service meng-inject disk dengan salah satu dari tiga cara:

| Injeksi | Memberi Anda |
| --- | --- |
| `private readonly files: StorageDisk` | Disk default, di sini `private` |
| `@InjectDisk('photos') private readonly photos: StorageDisk` | Disk bernama `photos` |
| `private readonly storage: Storage` | Semua disk: `storage.disk('photos')`, untuk kode yang memilih disk saat runtime |

Kesalahan konfigurasi menghentikan aplikasi saat startup. Tanpa `STORAGE_SIGNING_KEY`, `getOrThrow()` melaporkan key yang hilang; dengan key yang pendek, error menyatakan bahwa signing key harus memiliki minimal 32 karakter. Hal yang sama berlaku untuk `default` yang menyebut disk yang tidak ada, dan untuk class yang meng-inject nama disk yang tidak disediakan oleh konfigurasi mana pun:

```text
PhotosService injects the disk "photos" (@InjectDisk('photos')), but StorageModule has no disk by that name. Configured disks: private.
```

#### Mengunggah foto produk

Foto dapat berupa gambar JPEG, PNG, atau WebP dengan ukuran hingga 5 MiB. Aturan ini digunakan bersama oleh endpoint upload di bawah dan [upload dari mobile](/application/file-storage#upload-langsung-ke-storage-dari-aplikasi-mobile) di bagian selanjutnya:

```typescript
@@filename(products/photo-rules)
/** What a product photo may be, wherever it is uploaded from. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_SIZE = 5 * 1024 * 1024; // 5 MiB
/** Every photo gets a new key, so browsers and the CDN may cache it forever. */
export const PHOTO_CACHE_CONTROL = 'public, max-age=31536000, immutable';
```

Endpoint upload menggunakan `FileInterceptor()` dari `@nestjs/platform-express`, seperti upload pada umumnya. Perbedaannya ada pada opsi `storage`: `uploadToDisk()` adalah multer storage engine yang men-stream file ke sebuah disk, bukan ke memori atau folder sementara:

```typescript
@@filename(products/photos.controller)
import { BadRequestException, Controller, Get, Param, Post, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectDisk, serveFile, StorageDisk, uploadToDisk, type StoredUpload } from '@nestjs/storage';
import type { Request, Response } from 'express';
import { MAX_PHOTO_SIZE, PHOTO_CACHE_CONTROL, PHOTO_TYPES } from './photo-rules.js';
import { PhotosService } from './photos.service.js';

@Controller()
export class PhotosController {
  constructor(
    private readonly photosService: PhotosService,
    @InjectDisk('photos') private readonly photos: StorageDisk,
  ) {}

  @Post('products/:id/photo')
  @UseInterceptors(
    FileInterceptor('photo', {
      storage: uploadToDisk({ disk: 'photos', contentTypes: PHOTO_TYPES, cacheControl: PHOTO_CACHE_CONTROL }),
      limits: { fileSize: MAX_PHOTO_SIZE, files: 1 },
    }),
  )
  upload(@Param('id') id: string, @UploadedFile() file: StoredUpload | undefined) {
    if (!file) {
      throw new BadRequestException('Attach the image as the "photo" field');
    }
    return this.photosService.replace(id, file.key);
  }

  // Development only: in production a CDN serves the photos bucket at `publicUrl`
  @Get('photos/:file')
  serve(@Param('file') file: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return serveFile(this.photos, file, { req, res, disposition: 'inline' });
  }
}
```

Saat handler berjalan, foto sudah tersimpan. `uploadToDisk()` telah melakukan tiga hal:

- **Ia memeriksa file sebenarnya, bukan yang diklaim client.** Browser mengirim tipe yang ditebak dari nama file, dan sebuah script dapat mengirim apa saja, sehingga file yang dideklarasikan `image/png` bisa saja halaman HTML atau SVG berisi script. Engine membaca byte pertama dari stream, mendeteksi tipe dari signature-nya (JPEG, PNG, GIF, WebP, AVIF, HEIC, dan PDF sudah bawaan; [format lain](/application/file-storage#menerima-csv-dan-format-teks-lainnya) memerlukan detektor buatan Anda sendiri), dan menolak apa pun yang tidak ada di `contentTypes` dengan `415` sebelum satu byte pun ditulis. Content type yang disimpan adalah yang terdeteksi, bukan yang dikirim client.
- **Ia menegakkan batas ukuran tanpa meninggalkan file parsial.** multer berhenti membaca pada `limits.fileSize`. Engine kemudian menolak meng-commit apa yang diterimanya: request gagal dengan `413 File too large`, tidak ada yang tersimpan, dan tidak ada file yang tertimpa.
- **Ia memilih key.** Secara default, UUID acak dan ekstensi dari tipe yang terdeteksi, seperti `2f1c0d6e-….png`. Key yang unik itu penting: sebuah upload tidak pernah menimpa upload lain, dan foto yang di-cache tidak pernah menjadi usang.

`@UploadedFile()` mengembalikan `StoredUpload`: field multer yang biasa (`fieldname`, `originalname`, `mimetype`, `size`) ditambah `key`, `disk`, `contentType`, dan `etag`. `mimetype` tetap merupakan klaim client; gunakan `contentType`.

> info **Petunjuk** `ParseFilePipe` dan validator-nya berjalan setelah interceptor, ketika file yang di-stream sudah tersimpan, dan `FileTypeValidator` membutuhkan file di memori untuk memeriksa byte-nya. Dengan `uploadToDisk()`, periksa tipe dan ukuran di engine, seperti di atas. Pada Fastify, impor `FileInterceptor` dari `@nestjs/platform-fastify/multipart` dan daftarkan `@fastify/multipart`; `uploadToDisk()` bekerja sama pada keduanya.

Produk memiliki bentuk berikut, dan `ProductsService` milik aplikasi memiliki `findOne(id)`, yang melempar `NotFoundException` untuk id yang tidak dikenal, dan `setPhoto(id, key)`:

```typescript
@@filename(products/product)
export interface Product {
  id: string;
  name: string;
  /** Price in cents */
  price: number;
  /** Where the photo lives on the `photos` disk */
  photoKey?: string;
}
```

Service mencatat foto baru, dan menghapus foto sebelumnya:

```typescript
@@filename(products/photos.service)
import { Injectable } from '@nestjs/common';
import { InjectDisk, StorageDisk } from '@nestjs/storage';
import { ProductsService } from './products.service.js';

@Injectable()
export class PhotosService {
  constructor(
    private readonly productsService: ProductsService,
    @InjectDisk('photos') private readonly photos: StorageDisk,
  ) {}

  async replace(productId: string, key: string): Promise<{ id: string; photoUrl: string }> {
    let previous: string | undefined;
    try {
      previous = this.productsService.findOne(productId).photoKey;
      this.productsService.setPhoto(productId, key);
    } catch (error) {
      // The upload is already stored: don't leave it behind for a product that doesn't exist
      await this.photos.delete(key);
      throw error;
    }
    if (previous) {
      await this.photos.delete(previous);
    }
    return { id: productId, photoUrl: this.photos.url(key) };
  }
}
```

Interceptor berjalan sebelum handler, sehingga file tersimpan meskipun ternyata produknya tidak ada. Service menghapusnya dalam kasus itu, sehingga id yang salah ketik tidak meninggalkan file yatim. `url(key)` membangun URL publik dari `publicUrl` milik disk.

Route `GET photos/:file` menyajikan foto pada development. `serveFile()` men-stream file dari disk sebagai response, dengan `Content-Type`, `Content-Length`, `ETag`, `Last-Modified`, `Cache-Control` yang disimpan bersama file (`private` bila tidak ada, sehingga shared cache tidak pernah menyimpan file yang mungkin milik satu pengguna), dan `X-Content-Type-Options: nosniff`, sehingga browser tidak pernah menebak ulang tipenya. `disposition: 'inline'` membuat browser menampilkan gambar; untuk tipe yang dapat menjalankan script di origin Anda, seperti HTML atau SVG, `serveFile()` tetap mengirim `Content-Disposition: attachment`. Ia menjawab request `Range` dengan `206`, `If-None-Match` dengan `304`, dan file yang tidak ada dengan `404`.

Daftarkan feature module, dan impor `ProductsModule` di `AppModule`:

```typescript
@@filename(products/products.module)
import { Module } from '@nestjs/common';
import { PhotosController } from './photos.controller.js';
import { PhotosService } from './photos.service.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [PhotosController],
  providers: [ProductsService, PhotosService],
})
export class ProductsModule {}
```

##### Menerima CSV dan format teks lainnya

Deteksi bawaan mengenali format berdasarkan byte tetap di awal file. File CSV tidak memiliki signature seperti itu, sehingga `contentTypes: ['text/csv']` saja akan menolak setiap CSV dengan `415`. Untuk format seperti itu, berikan `detectContentType`: sebuah fungsi yang menerima bagian awal file dan mengembalikan tipenya, atau `undefined` jika tidak mengenalinya.

Staf memperbarui harga dengan mengunggah ekspor spreadsheet. Aplikasi mengenalinya dari baris header:

```typescript
@@filename(products/price-list)
/** The header row of a price list exported from the spreadsheet */
const PRICE_LIST_HEADER = 'sku,price';

/** Recognizes a price list by its first line. It doesn't check the rows. */
export function detectPriceList(bytes: Buffer): string | undefined {
  // Spreadsheet apps often start a UTF-8 export with a byte order mark: TextDecoder drops it
  const text = new TextDecoder().decode(bytes);
  const header = text.split(/\r?\n/, 1)[0];
  return header === PRICE_LIST_HEADER ? 'text/csv; charset=utf-8' : undefined;
}
```

Endpoint upload mengizinkan `text/csv` dan meneruskan fungsi tersebut ke `uploadToDisk()`. Daftar harga disimpan ke disk privat, karena belum ada yang memeriksa baris-barisnya:

```typescript
@@filename(products/price-lists.controller)
@Post('products/price-lists')
@UseInterceptors(
  FileInterceptor('prices', {
    storage: uploadToDisk({
      disk: 'private',
      key: (file) => `price-lists/${randomUUID()}${file.extension}`,
      contentTypes: ['text/csv'],
      detectContentType: detectPriceList,
    }),
    limits: { fileSize: 1024 * 1024, files: 1 },
  }),
)
importPrices(@UploadedFile() file: StoredUpload | undefined) {
  if (!file) {
    throw new BadRequestException('Attach the price list as the "prices" field');
  }
  return this.priceListsService.import(file.key);
}
```

- **Deteksi bawaan didahulukan.** Fungsi ini hanya berjalan ketika file bukan salah satu format bawaan. PNG yang diganti namanya menjadi `prices.csv` tetap terdeteksi sebagai PNG, lalu ditolak. Memberikan helper `detectContentType()` yang diekspor sebagai option tidak berpengaruh apa pun, karena itu adalah pemeriksaan yang sudah dijalankan.
- **Fungsi hanya melihat bagian awal file.** `bytes` berisi 4 KiB pertama, atau seluruh file jika ukurannya lebih kecil. Untuk mengubahnya, atur `contentTypeSampleBytes` ke bilangan bulat dari 1 byte hingga 64 KiB (membutuhkan `detectContentType`). Argumen kedua berisi `originalname` dan `mimetype`, tetapi keduanya hanyalah klaim client, jadi tentukan berdasarkan byte.
- **Nilai yang dikembalikan diperiksa terhadap `contentTypes`.** Tipe dibandingkan tanpa parameternya: `text/csv` dalam daftar mengizinkan `text/csv; charset=utf-8`. Ketika fungsi mengembalikan `undefined`, atau tipe yang tidak ada dalam daftar, upload ditolak dengan `415` sebelum satu byte pun ditulis. Tanpa `contentTypes`, tipe apa pun yang dikembalikan diterima, dan file yang tidak dikenali disimpan sebagai `application/octet-stream`.
- **Tipe yang dikembalikan adalah tipe yang digunakan untuk menyimpan dan menyajikan file.** Sertakan charset untuk format teks. Tipe ini juga menentukan ekstensi: `file.extension` adalah `.csv` di `key()` di atas, dan key default juga berakhir dengan ekstensi tersebut.
- **Fungsi boleh async.** Engine menunggu promise selesai selagi menahan request, sehingga harus selesai dengan cepat. Kembalikan `undefined` untuk file yang tidak Anda kenali alih-alih melempar error: error menggagalkan upload seperti di bagian lain dalam request, sehingga selain `HttpException` akan menjadi `500` alih-alih `415`. Hal yang sama berlaku jika mengembalikan selain string atau `undefined`.

> warning **Peringatan** Fungsi ini mengklasifikasikan bagian awal file. Fungsi ini tidak memvalidasi file: daftar harga dengan header yang benar bisa berisi apa saja setelahnya. `PriceListsService.import()` harus membaca seluruh file, memeriksa setiap baris, dan menghapus `file.key` saat menolak daftar tersebut, seperti pada pemeriksaan apa pun yang berjalan setelah interceptor.

#### Menjaga invoice tetap privat

Invoice dibuat saat pertama kali pelanggan memintanya dan disimpan di disk privat. Aplikasi sungguhan merender PDF dengan library atau layanan rendering; stand-in ini sudah cukup untuk mengikuti alurnya:

```typescript
@@filename(invoices/render-invoice)
import type { Order } from '../orders/order.interface.js';

const usd = (cents: number) => (cents / 100).toFixed(2);

/** A stand-in for a real PDF renderer (pdfkit, a headless browser, a rendering service). */
export function renderInvoice(order: Order): Buffer {
  const lines = order.items.map((item) => `% ${item.quantity} x ${item.name}  ${usd(item.price)}`);
  return Buffer.from(
    ['%PDF-1.7', `% Invoice for ${order.id}`, ...lines, `% Total ${usd(order.total)} USD`, '%%EOF', ''].join('\n'),
  );
}
```

Service membaca order dengan `OrdersService` milik aplikasi, di mana order `ord_1000` sudah dibayar dan `ord_1001` belum, menyimpan invoice sekali saja, dan mengembalikan signed link ke invoice tersebut:

```typescript
@@filename(invoices/invoices.service)
import { ConflictException, Injectable } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import { OrdersService } from '../orders/orders.service.js';
import { renderInvoice } from './render-invoice.js';

@Injectable()
export class InvoicesService {
  constructor(
    private readonly ordersService: OrdersService,
    // No name: the default disk, `private`
    private readonly storageDisk: StorageDisk,
  ) {}

  async downloadUrl(orderId: string) {
    const order = this.ordersService.findOne(orderId);
    if (order.status === 'pending') {
      throw new ConflictException(`Order ${orderId} has not been paid yet`);
    }
    const key = `invoices/${order.id}.pdf`;
    if (!(await this.storageDisk.exists(key))) {
      await this.storageDisk.put(key, renderInvoice(order), {
        contentType: 'application/pdf',
        metadata: { orderId: order.id },
      });
    }
    const url = await this.storageDisk.signedUrl(key, {
      expiresIn: '5m',
      filename: `invoice-${order.id}.pdf`,
    });
    return { url };
  }
}
```

`put()` menerima `Buffer`, string, `Uint8Array`, stream Node, `ReadableStream` web, atau async iterable berisi byte apa pun. Di setiap disk, penulisan bersifat atomik: pembaca melihat file lama atau yang baru, tidak pernah setengah dari salah satunya, dan penulisan yang gagal tidak meninggalkan sisa apa pun. `metadata` menyimpan nilai string milik Anda bersama file; `stat()` dan `get()` mengembalikannya.

Untuk `LocalDisk`, penulisan filesystem yang gagal menghapus file sementara dan mempertahankan file yang sudah ada. Jika penulisan tidak membuat kemajuan, atau ukuran yang tersimpan berbeda dari byte yang ditulis, `put()` menolak dengan `StorageError`.

`signedUrl()` mengembalikan link yang berfungsi tanpa kredensial lain hingga kedaluwarsa. `expiresIn` adalah durasi: `'5m'`, `'1h'`, atau milidetik, default 15 menit dan maksimal 7 hari, batas S3. `filename` menentukan nama yang digunakan browser untuk menyimpan file.

Endpoint mengembalikan link, bukan file, sehingga halaman web atau aplikasi mobile dapat membukanya secara langsung:

```typescript
@@filename(orders/orders.controller)
import { Controller, Get, Param } from '@nestjs/common';
import { InvoicesService } from '../invoices/invoices.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Get(':id/invoice')
  invoice(@Param('id') id: string) {
    return this.invoicesService.downloadUrl(id);
  }
}
```

Daftarkan `OrdersController`, `OrdersService`, dan `InvoicesService` di `OrdersModule`. Di aplikasi sungguhan, endpoint juga memeriksa bahwa invoice milik pelanggan yang sedang login, misalnya dengan policy dari tutorial [authorization](/security/authorization). Link itu sendiri tidak memerlukan pemeriksaan: siapa pun yang memilikinya dapat mengunduh satu file tersebut hingga kedaluwarsa.

#### Menyajikan signed URL saat development

Dengan disk lokal, signed link mengarah ke aplikasi itu sendiri, `http://localhost:3000/files?key=…&expires=…&signature=…`, sehingga aplikasi memerlukan route yang memverifikasi dan menyajikannya:

```typescript
@@filename(files/files.controller)
import { Controller, Get, Req, Res } from '@nestjs/common';
import { serveSignedUrl, StorageDisk } from '@nestjs/storage';
import type { Request, Response } from 'express';

/**
 * Serves the private disk's signed URLs when it is a local disk. With S3, the URLs point at
 * the bucket and this route answers 404.
 */
@Controller('files')
export class FilesController {
  constructor(private readonly storageDisk: StorageDisk) {}

  @Get()
  download(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return serveSignedUrl(this.storageDisk, { req, res });
  }
}
```

`serveSignedUrl()` memeriksa signature, waktu kedaluwarsa, dan method, lalu menjawab seperti `serveFile()`, dengan nama file yang digunakan saat link ditandatangani. Signature mencakup route (`baseUrl`), key, waktu kedaluwarsa, dan nama file, sehingga mengubah salah satunya menghasilkan `403 Invalid signed URL`, link yang melewati waktu kedaluwarsa menghasilkan `403 The signed URL has expired`, dan link yang diterbitkan untuk route satu disk ditolak oleh disk lain, meskipun keduanya menggunakan signing key yang sama. Download manager dapat melanjutkan file besar dengan request `Range`.

Daftarkan controller di `FilesModule`, dan impor di `AppModule` bersama fitur lainnya:

```typescript
@@filename(app.module)
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { StorageModule } from '@nestjs/storage';
import configuration from './config/configuration.js';
import { FilesModule } from './files/files.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ProductsModule } from './products/products.module.js';
import { createStorageOptions } from './storage/storage.config.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    StorageModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createStorageOptions,
    }),
    ProductsModule,
    OrdersModule,
    FilesModule,
  ],
})
export class AppModule {}
```

Route tetap ada di aplikasi pada production. Di sana, disk privat adalah disk S3 yang signed URL-nya mengarah ke bucket, sehingga `serveSignedUrl()` tidak punya apa pun untuk disajikan dan menjawab `404`.

#### Upload langsung ke storage dari aplikasi mobile

Tim gudang memotret produk dengan aplikasi mobile. Fotonya besar, dan ponsel sering berada pada koneksi lambat, sehingga upload melalui API akan menahan koneksi dan request selama prosesnya berlangsung. Sebagai gantinya, aplikasi meminta upload URL dari API, mengirim foto langsung ke storage, lalu memberi tahu API bahwa upload selesai:

1. `POST /products/:id/photo/uploads` dengan tipe dan ukuran foto mengembalikan signed upload URL.
2. Aplikasi mengirim foto ke URL tersebut dengan `PUT`.
3. `PUT /products/:id/photo` dengan key upload menjadikannya foto produk.

Upload masuk ke disk privat, di bawah `incoming/`, karena API belum memeriksanya. Hanya setelah memeriksanya, API menyalinnya ke disk foto:

```typescript
@@filename(products/photos.service)
@Injectable()
export class PhotosService {
  constructor(
    private readonly productsService: ProductsService,
    @InjectDisk('photos') private readonly photos: StorageDisk,
    @InjectDisk('private') private readonly uploads: StorageDisk,
  ) {}

  // ...

  async createUpload(productId: string, contentType: string, size: number) {
    this.productsService.findOne(productId);
    if (!PHOTO_TYPES.includes(contentType)) {
      throw new UnsupportedMediaTypeException(`A photo must be one of: ${PHOTO_TYPES.join(', ')}`);
    }
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_PHOTO_SIZE) {
      throw new BadRequestException(`size must be between 1 and ${MAX_PHOTO_SIZE} bytes`);
    }
    // Private until checked; the product id in the key ties the upload to this product
    const key = `incoming/${productId}/${randomUUID()}`;
    const upload = await this.uploads.signedUpload(key, { contentType, contentLength: size, expiresIn: '10m' });
    return { key, ...upload };
  }

  async completeUpload(productId: string, key: string) {
    this.productsService.findOne(productId);
    // Only keys this endpoint handed out for this product: never copy an arbitrary private
    // file (an invoice) to the public photos disk.
    const prefix = `incoming/${productId}/`;
    if (typeof key !== 'string' || !key.startsWith(prefix) || !/^[0-9a-f-]{36}$/.test(key.slice(prefix.length))) {
      throw new BadRequestException('Unknown upload');
    }
    const file = await this.uploads.stat(key).catch((error: unknown) => {
      if (error instanceof StorageFileNotFoundError) {
        throw new BadRequestException('Upload the file first');
      }
      throw error;
    });
    if (file.size > MAX_PHOTO_SIZE) {
      await this.uploads.delete(key);
      throw new PayloadTooLargeException('File too large');
    }
    // The client chose the Content-Type: check what the bytes are
    const head = await this.uploads.get(key, { range: { start: 0, end: 15 } });
    const type = detectContentType(await buffer(head.body));
    if (!type || !PHOTO_TYPES.includes(type)) {
      await this.uploads.delete(key);
      throw new UnsupportedMediaTypeException(`A photo must be one of: ${PHOTO_TYPES.join(', ')}`);
    }
    // Stream it from the private disk to the public one
    const photoKey = `${randomUUID()}${EXTENSIONS[type]}`;
    const { body } = await this.uploads.get(key);
    await this.photos.put(photoKey, body, {
      contentType: type,
      contentLength: file.size,
      cacheControl: PHOTO_CACHE_CONTROL,
    });
    await this.uploads.delete(key);
    return this.replace(productId, photoKey);
  }
}
```

`signedUpload()` mengembalikan URL, method (`PUT`), header yang harus dikirim client, dan kapan URL kedaluwarsa. URL ditandatangani tepat untuk content type dan ukuran yang dideklarasikan: `Content-Type` yang berbeda, atau body dengan panjang lain, ditolak oleh storage (`403`), sehingga aplikasi tidak dapat mengirim video 2 GB padahal mengumumkan foto 2 MB.

Tipe yang dideklarasikan tetap hanya klaim client. Karena itu `completeUpload()` memperlakukan upload sebagai tidak tepercaya:

- **Key harus yang dibagikan untuk produk ini.** Tanpa pemeriksaan itu, client bisa mengirim `invoices/ord_1000.pdf` dan membuat API menyalin invoice milik orang lain ke disk foto publik.
- **Ukuran diperiksa lagi** dengan `stat()`, yang mengembalikan metadata file tanpa body-nya.
- **Byte diperiksa** dengan membaca hanya 16 byte pertama, melalui `get()` berentang, dan meneruskannya ke `detectContentType()`, yang mengenali JPEG, PNG, GIF, WebP, AVIF, HEIC, dan PDF.

Baru setelah itu foto di-stream dari satu disk ke disk lain: `get()` mengembalikan body sebagai stream Node, dan `put()` menerimanya, sehingga file tidak pernah berada utuh di memori. Di S3, itu berarti download dan upload melalui instance API, yang cukup untuk foto; untuk file yang sangat besar, Anda akan memprosesnya di tempat file berada, misalnya dengan job.

Dua route di controller meneruskan request:

```typescript
@@filename(products/photos.controller)
// The mobile app asks for an upload URL, sends the photo there, then submits its key
@Post('products/:id/photo/uploads')
createUpload(@Param('id') id: string, @Body() body: { contentType: string; size: number }) {
  return this.photosService.createUpload(id, body.contentType, body.size);
}

@Put('products/:id/photo')
completeUpload(@Param('id') id: string, @Body('key') key: string) {
  return this.photosService.completeUpload(id, key);
}
```

Dengan disk lokal, upload URL kembali mengarah ke aplikasi, sehingga `FilesController` juga menerima `PUT`. `receiveSignedUpload()` melakukan apa yang dilakukan S3 pada presigned URL: memeriksa signature, waktu kedaluwarsa, content type, dan panjang, lalu men-stream body ke disk:

```typescript
@@filename(files/files.controller)
import { Controller, Get, Put, Req, Res } from '@nestjs/common';
import { receiveSignedUpload, serveSignedUrl, StorageDisk } from '@nestjs/storage';
import type { Request, Response } from 'express';

/**
 * Serves the private disk's signed URLs when it is a local disk. With S3, the URLs point at
 * the bucket and this route answers 404.
 */
@Controller('files')
export class FilesController {
  constructor(private readonly storageDisk: StorageDisk) {}

  @Get()
  download(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return serveSignedUrl(this.storageDisk, { req, res });
  }

  @Put()
  upload(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return receiveSignedUpload(this.storageDisk, { req, res });
  }
}
```

> info **Petunjuk** Pada Fastify, body upload harus sampai ke handler tanpa dibaca. Secara default Fastify hanya mem-parse JSON dan teks biasa serta menjawab content type lain dengan `415`, jadi daftarkan parser catch-all yang membiarkan body apa adanya: `app.getHttpAdapter().getInstance().addContentTypeParser('*', (req, payload, done) => done(null))`.

Upload yang tidak pernah diselesaikan tetap berada di bawah `incoming/`. Di S3, lifecycle rule menghapusnya setelah sehari (lihat production checklist).

#### Gunakan S3 atau R2 di production

Di production, kedua disk menjadi disk S3. Disk lokal tidak dapat melayani di sana: file system container dibuang saat task diganti (deploy, scale-in, node yang gagal), sehingga berkas ikut hilang, dan instance lain tidak dapat membacanya. Hanya factory yang berubah; setiap service, controller, dan signed URL tetap berfungsi:

```typescript
@@filename(storage/storage.config)
import { ConfigService } from '@nestjs/config';
import { LocalDisk, S3Disk, type StorageModuleOptions } from '@nestjs/storage';

export function createStorageOptions(config: ConfigService): StorageModuleOptions {
  if (config.get('storage.driver') === 's3') {
    const s3 = {
      endpoint: config.get<string>('storage.s3.endpoint'),
      region: config.getOrThrow<string>('storage.s3.region'),
    };
    return {
      default: 'private',
      disks: {
        photos: new S3Disk({
          ...s3,
          bucket: config.getOrThrow<string>('storage.s3.photosBucket'),
          publicUrl: config.getOrThrow<string>('storage.s3.photosUrl'),
        }),
        private: new S3Disk({
          ...s3,
          bucket: config.getOrThrow<string>('storage.s3.privateBucket'),
        }),
      },
    };
  }

  // ... the local disks from before
}
```

`S3Disk` membaca kredensial dari variabel standar `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, dan `AWS_SESSION_TOKEN`, kecuali Anda memberikan `credentials`, baik berupa objek maupun fungsi yang mengembalikannya (dipanggil sebelum setiap request, untuk kredensial yang dirotasi). Tanpa kredensial, aplikasi tidak akan berjalan. Class yang sama mendukung beberapa service:

| Service | Pengaturan |
| --- | --- |
| AWS S3 | `region`, seperti `eu-central-1`. Tanpa `endpoint` |
| Cloudflare R2 | `endpoint: 'https://<account id>.r2.cloudflarestorage.com'`, `region: 'auto'` |
| MinIO | `endpoint: 'http://minio:9000'`, `forcePathStyle: true` |
| Backblaze B2 | `endpoint: 'https://s3.<region>.backblazeb2.com'`, `region` |
| Google Cloud Storage | `endpoint: 'https://storage.googleapis.com'`, kunci HMAC sebagai kredensial, `batchDelete: false` |

Dengan S3, `signedUrl()` dan `signedUpload()` mengembalikan presigned URL, yang ditandatangani dengan kredensial dan diverifikasi sendiri oleh bucket: route `/files` milik aplikasi tidak terlibat. `url()` mengembalikan URL di bawah `publicUrl`, biasanya CDN atau domain bucket publik R2 di depan bucket foto.

Upload juga di-stream ke S3. File hingga 8 MiB diunggah dalam satu request; file yang lebih besar, atau stream yang panjangnya tidak diketahui, diunggah sebagai multipart upload, empat bagian berukuran 8 MiB sekaligus, dan dibatalkan jika terjadi kegagalan, sehingga upload yang gagal tidak pernah menjadi file. Request yang gagal karena network error, timeout, throttling (`429`, `SlowDown`) atau `5xx` akan dicoba ulang dengan backoff, hingga 3 kali percobaan secara total. `multipart`, `retry`, dan `timeout` mengatur hal ini per disk. `retry` berupa jumlah percobaan, `false` untuk satu kali saja, atau objek: `attempts`, `backoff` (`delay`, `factor`, `maxDelay`, dan `jitter`, atau fungsi dari percobaan dan error yang mengembalikan waktu tunggu) dan `retryIf(error, attempt)`, yang mengembalikan `false` untuk berhenti mencoba ulang.

> info **Petunjuk** Setiap request S3 ditandatangani dengan Signature Version 4, yang diimplementasikan di atas `node:crypto`. Implementasi ini diperiksa terhadap test suite AWS Signature Version 4 dan contoh di referensi Amazon S3 API, sehingga tidak ada AWS SDK yang perlu diinstal.

#### Mengunggah video besar secara bertahap

Tim gudang juga merekam video produk singkat, sering kali beberapa ratus megabyte. Satu signed upload dapat menampungnya, tetapi ponsel yang kehilangan koneksi di tengah jalan harus mengirim ulang seluruh video. **Multipart upload** mengirim video dalam beberapa bagian: bagian yang gagal dikirim ulang sendiri, dan aplikasi yang ditutup di tengah upload dapat menanyakan bagian mana yang sudah sampai lalu melanjutkan dari sana.

Multipart upload adalah fitur S3, sehingga method ini hanya ada di `S3Disk`. Disk lokal tidak memiliki yang serupa, jadi untuk mencoba bagian ini di development, jalankan MinIO dan mulai aplikasi dengan `STORAGE_DRIVER=s3` serta `S3_ENDPOINT` yang mengarah ke sana.

Aturan untuk video diletakkan di samping aturan foto. Setiap bagian kecuali yang terakhir memiliki ukuran yang sama: S3 membutuhkan minimal 5 MiB untuk masing-masing bagian, dan Cloudflare R2 juga mengharuskan ukurannya sama:

```typescript
@@filename(products/video-rules)
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
/** The size of every part but the last, which may be smaller. */
export const VIDEO_PART_SIZE = 16 * 1024 * 1024; // 16 MiB
/** 128 parts of 16 MiB: a video of up to 2 GiB. */
export const MAX_VIDEO_PARTS = 128;
```

Upload berjalan melalui lima endpoint. Aplikasi memulai upload, meminta signed URL untuk setiap bagian dan mengirim bagian tersebut ke sana, lalu menyelesaikan upload dengan `ETag` yang diberikan sebagai jawaban untuk setiap bagian. Aplikasi yang melanjutkan akan mendaftar bagian yang sudah sampai dan hanya mengirim sisanya; aplikasi yang menyerah akan membatalkan (abort):

```typescript
@@filename(products/videos.service)
import { BadRequestException, HttpException, Injectable, NotImplementedException, UnsupportedMediaTypeException } from '@nestjs/common';
import { InjectDisk, S3Disk, StorageDisk, StorageMultipartUploadError, type StorageUploadedPart } from '@nestjs/storage';
import { randomUUID } from 'node:crypto';
import { ProductsService } from './products.service.js';
import { MAX_VIDEO_PARTS, VIDEO_PART_SIZE, VIDEO_TYPES } from './video-rules.js';

@Injectable()
export class VideosService {
  constructor(
    private readonly productsService: ProductsService,
    @InjectDisk('private') private readonly uploads: StorageDisk,
  ) {}

  async createUpload(productId: string, contentType: string) {
    this.productsService.findOne(productId);
    if (!VIDEO_TYPES.includes(contentType)) {
      throw new UnsupportedMediaTypeException(`A video must be one of: ${VIDEO_TYPES.join(', ')}`);
    }
    const key = `videos/${productId}/${randomUUID()}`;
    const { uploadId } = await this.s3().createMultipartUpload(key, { contentType });
    return { key, uploadId, partSize: VIDEO_PART_SIZE };
  }

  signPart(productId: string, key: string, uploadId: string, partNumber: number, size: number) {
    this.checkUpload(productId, key);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_VIDEO_PARTS) {
      throw new BadRequestException(`partNumber must be between 1 and ${MAX_VIDEO_PARTS}`);
    }
    if (!Number.isSafeInteger(size) || size < 1 || size > VIDEO_PART_SIZE) {
      throw new BadRequestException(`size must be between 1 and ${VIDEO_PART_SIZE} bytes`);
    }
    return this.s3().signedUploadPart(key, uploadId, partNumber, { contentLength: size, expiresIn: '15m' });
  }

  uploadedParts(productId: string, key: string, uploadId: string) {
    this.checkUpload(productId, key);
    return this.s3().listUploadedParts(key, uploadId).catch(toHttpError);
  }

  async completeUpload(productId: string, key: string, uploadId: string, parts: StorageUploadedPart[]) {
    const previous = this.checkUpload(productId, key).videoKey;
    const video = await this.s3().completeMultipartUpload(key, uploadId, parts).catch(toHttpError);
    this.productsService.setVideo(productId, key);
    if (previous) {
      await this.uploads.delete(previous);
    }
    return { id: productId, videoKey: key, size: video.size };
  }

  async abortUpload(productId: string, key: string, uploadId: string) {
    this.checkUpload(productId, key);
    await this.s3().abortMultipartUpload(key, uploadId).catch(toHttpError);
  }

  /** Only keys createUpload() handed out for this product. */
  private checkUpload(productId: string, key: string) {
    const product = this.productsService.findOne(productId);
    const prefix = `videos/${productId}/`;
    if (typeof key !== 'string' || !key.startsWith(prefix) || !/^[0-9a-f-]{36}$/.test(key.slice(prefix.length))) {
      throw new BadRequestException('Unknown upload');
    }
    return product;
  }

  /** The local disks of development have no multipart uploads. */
  private s3(): S3Disk {
    if (!(this.uploads instanceof S3Disk)) {
      throw new NotImplementedException('Video uploads need the S3 disks (STORAGE_DRIVER=s3)');
    }
    return this.uploads;
  }
}

/** An upload that is gone, or parts that don't match the uploaded ones, are the client's mistake. */
function toHttpError(error: unknown): never {
  if (error instanceof StorageMultipartUploadError) {
    throw new HttpException(error.message, error.status);
  }
  throw error;
}
```

Kesalahan dari sisi client dikembalikan sebagai `StorageMultipartUploadError` dengan `status`: `404` untuk upload yang sudah tidak ada (selesai, dibatalkan, atau kedaluwarsa), `400` untuk bagian yang hilang, didaftarkan dengan `ETag` yang salah, atau terlalu kecil. `toHttpError()` mengubahnya menjadi `HttpException` yang sesuai; selain itu merupakan masalah store atau konfigurasi, dan tetap berupa `500`.

Setelah S3 menggabungkan semua bagian, `completeMultipartUpload()` membaca ukuran dan tipe file dengan satu request tambahan. Jika request tersebut gagal, pemanggilan ditolak dengan `StorageError` biasa yang `cause`-nya adalah kegagalan tersebut: file sudah tertulis, jadi jangan menyelesaikan upload lagi.

> warning **Peringatan** Content type adalah yang dideklarasikan aplikasi saat memulai upload. Berbeda dengan foto, byte video tidak diperiksa, jadi video tetap berada di disk privat: transcode atau periksa sebelum Anda menampilkannya kepada siapa pun.

Controller meneruskan request. `Product` mendapat `videoKey`, dan `ProductsService` mendapat `setVideo(id, key)` seperti `setPhoto()`:

```typescript
@@filename(products/videos.controller)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { StorageUploadedPart } from '@nestjs/storage';
import { VideosService } from './videos.service.js';

@Controller('products/:id/video')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post('uploads')
  createUpload(@Param('id') id: string, @Body('contentType') contentType: string) {
    return this.videosService.createUpload(id, contentType);
  }

  @Post('uploads/parts')
  signPart(@Param('id') id: string, @Body() body: { key: string; uploadId: string; partNumber: number; size: number }) {
    return this.videosService.signPart(id, body.key, body.uploadId, body.partNumber, body.size);
  }

  @Get('uploads/parts')
  uploadedParts(@Param('id') id: string, @Query('key') key: string, @Query('uploadId') uploadId: string) {
    return this.videosService.uploadedParts(id, key, uploadId);
  }

  @Put()
  completeUpload(
    @Param('id') id: string,
    @Body() body: { key: string; uploadId: string; parts: StorageUploadedPart[] },
  ) {
    return this.videosService.completeUpload(id, body.key, body.uploadId, body.parts);
  }

  @Delete('uploads')
  @HttpCode(204)
  abortUpload(@Param('id') id: string, @Query('key') key: string, @Query('uploadId') uploadId: string) {
    return this.videosService.abortUpload(id, key, uploadId);
  }
}
```

`completeMultipartUpload()` memeriksa `parts` yang diberikan dan melempar `TypeError` untuk daftar yang kosong, menyebut satu bagian dua kali, atau tidak memiliki `ETag`. Karena daftar tersebut berasal dari client, validasi body sebelum sampai ke sana, misalnya dengan DTO dan [`ValidationPipe`](/application/validation).

Upload yang tidak pernah diselesaikan atau dibatalkan tetap menyimpan bagiannya di bucket, dan S3 menagihnya, meskipun tidak pernah muncul di `list()`. Aturan lifecycle di [production checklist](/application/file-storage#production-checklist) membatalkannya setelah satu hari.

> info **Petunjuk** Plugin `@uppy/aws-s3` dari Uppy, mulai versi 6, mengirim setiap request multipart ke S3 sendiri, dengan URL yang di-presign server untuk masing-masing request. Endpoint ini menjalankan upload di server dan hanya mem-presign bagian-bagiannya, sehingga tidak kompatibel dengannya.

#### Mencobanya

Jalankan aplikasi dengan signing key, di direktori yang berisi `kibble.png`, `scratching-post.jpg`, dan `notes.txt`:

```bash
$ export STORAGE_SIGNING_KEY=$(openssl rand -hex 32)
$ npm run start
```

Unggah sebuah foto. Lalu coba file teks yang dideklarasikan sebagai gambar, yang ditolak aplikasi tanpa disimpan:

```bash
$ curl -F photo=@kibble.png localhost:3000/products/salmon-kibble-2kg/photo
{"id":"salmon-kibble-2kg","photoUrl":"http://localhost:3000/photos/b098be38-74b4-427a-8239-0ab3dc3a31d2.png"}

$ curl -F 'photo=@notes.txt;type=image/png' localhost:3000/products/salmon-kibble-2kg/photo
{"message":"File type not allowed. Allowed types: image/jpeg, image/png, image/webp","error":"Unsupported Media Type","statusCode":415}
```

Ambil header sebuah foto:

```bash
$ PHOTO=$(curl -s -F photo=@kibble.png localhost:3000/products/salmon-kibble-2kg/photo | jq -r .photoUrl)
$ curl -sI "$PHOTO" | grep -iE '^(content-|cache-control|x-content)'
X-Content-Type-Options: nosniff
Cache-Control: public, max-age=31536000, immutable
Content-Type: image/png
Content-Disposition: inline; filename="fc54756b-b451-41a8-82c9-2b979f99849a.png"
Content-Length: 70
```

Dapatkan signed link ke sebuah invoice, unduh, lalu coba link yang sama untuk order lain:

```bash
$ curl localhost:3000/orders/ord_1000/invoice
{"url":"http://localhost:3000/files?key=invoices%2Ford_1000.pdf&expires=1790319338&disposition=attachment%3B+filename%3D%22invoice-ord_1000.pdf%22&signature=w1O_KuRThM1epUeyqpsbXNGfECkQ9605tZzNjVFMsy8"}

$ INVOICE=$(curl -s localhost:3000/orders/ord_1000/invoice | jq -r .url)
$ curl -sOJ "$INVOICE"
$ head -c 8 invoice-ord_1000.pdf
%PDF-1.7

$ curl "${INVOICE/ord_1000/ord_1001}"
{"message":"Invalid signed URL","error":"Forbidden","statusCode":403}
```

Terakhir, unggah foto seperti yang dilakukan aplikasi mobile. Minta upload URL, kirim file ke sana, lalu kirimkan key-nya:

```bash
$ curl -s localhost:3000/products/sisal-scratching-post/photo/uploads --json "{\"contentType\":\"image/jpeg\",\"size\":$(wc -c < scratching-post.jpg)}" | tee upload.json | jq
{
  "key": "incoming/sisal-scratching-post/7fe80da3-4710-4940-a904-4a1756280440",
  "url": "http://localhost:3000/files?key=incoming%2Fsisal-scratching-post%2F7fe80da3-4710-4940-a904-4a1756280440&expires=1790319638&method=PUT&type=image%2Fjpeg&length=2011&signature=vx-LwzqLUUeTQevHKTDjguRTM3c_FWOjCbik1Uo6Ojg",
  "method": "PUT",
  "headers": {
    "content-type": "image/jpeg"
  },
  "expiresAt": "2026-09-25T07:00:38.736Z"
}

$ curl -T scratching-post.jpg -H 'content-type: image/jpeg' "$(jq -r .url upload.json)"
{"key":"incoming/sisal-scratching-post/7fe80da3-4710-4940-a904-4a1756280440","size":2011,"contentType":"image/jpeg","etag":"\"7db-65c4922577c58\""}

$ curl -X PUT localhost:3000/products/sisal-scratching-post/photo --json "$(jq -c '{key}' upload.json)"
{"id":"sisal-scratching-post","photoUrl":"http://localhost:3000/photos/5329e44d-7a45-49a5-96eb-6ea0016da7eb.jpg"}
```

Berkas berada di `storage/photos` dan `storage/private`, sebagai file biasa: `storage/private/invoices/ord_1000.pdf` adalah invoice tersebut. Folder `.nest-storage` di masing-masing menyimpan file sementara selama penulisan, serta metadata yang tidak dapat dibawa oleh nama file.

#### Pengujian

`InMemoryDisk` menyimpan file di memori dan berperilaku seperti disk lainnya: aturan key, range, listing, metadata, dan signed URL yang sama. Seperti S3, disk ini dapat menyimpan `a` dan `a/b` sekaligus, yang ditolak disk lokal dengan `StorageKeyConflictError`. Dalam pengujian end-to-end, ganti disk dengan meng-override `STORAGE_MODULE_OPTIONS`, yaitu options yang akan dikembalikan oleh factory:

```typescript
@@filename(test/photos.e2e-spec)
import type { INestApplication } from '@nestjs/common';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

describe('Product photos', () => {
  let app: INestApplication;
  const photos = new InMemoryDisk({ publicUrl: 'https://photos.example.com' });
  const files = new InMemoryDisk({
    signedUrls: { baseUrl: 'https://api.example.com/files', keys: ['test-signing-key-0123456789abcdef'] },
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({ default: 'private', disks: { photos, private: files } })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());
  beforeEach(() => photos.clear());

  it('stores the photo and returns its public URL', async () => {
    const res = await request(app.getHttpServer())
      .post('/products/salmon-kibble-2kg/photo')
      .attach('photo', PNG, 'photo.png')
      .expect(201);

    const [key] = photos.keys();
    expect(res.body.photoUrl).toBe(`https://photos.example.com/${key}`);
    expect(await photos.getBuffer(key)).toEqual(PNG);
  });

  it('refuses a file that is not an image', async () => {
    await request(app.getHttpServer())
      .post('/products/salmon-kibble-2kg/photo')
      .attach('photo', Buffer.from('<html></html>'), 'photo.png')
      .expect(415);

    expect(photos.keys()).toEqual([]);
  });
});
```

Options yang di-override menggantikan hasil factory, sehingga pengujian tidak membutuhkan signing key dan tidak menyentuh file system. `keys()` mendaftar isi sebuah disk dan `clear()` mengosongkannya. Upload berjalan melalui multer dan `uploadToDisk()` seperti di production; hanya tempat mendaratnya byte yang berbeda.

Untuk menguji apa yang sampai ke file system sungguhan, gunakan `LocalDisk` pada direktori sementara. Untuk perilaku khusus S3, seperti presigned URL atau multipart upload, arahkan `S3Disk` ke MinIO atau server kompatibel S3 lain yang berjalan secara lokal.

#### Production checklist

- **Pisahkan file publik dan privat di bucket yang berbeda.** Beri bucket foto akses baca publik, atau letakkan CDN di depannya dan arahkan `publicUrl` ke CDN tersebut. Jaga bucket privat tetap sepenuhnya privat: invoice dan upload hanya dapat diakses melalui signed URL. Tidak ada flag publik per file, karena bucket S3 baru menonaktifkan object ACL, dan flag pada satu file mudah keliru.
- **Kedaluwarsakan upload yang ditinggalkan.** Tambahkan aturan lifecycle pada bucket privat yang menghapus objek di bawah `incoming/` setelah satu hari, dan satu aturan yang membatalkan multipart upload yang tidak selesai setelah satu hari.
- **Izinkan upload langsung dari browser dengan CORS.** Aplikasi mobile tidak membutuhkannya, tetapi halaman web yang mengirim `PUT` ke presigned URL membutuhkannya: izinkan `PUT` dari origin situs Anda, dengan header `Content-Type`. Untuk [multipart upload](/application/file-storage#mengunggah-video-besar-secara-bertahap), cantumkan juga `ETag` di `ExposeHeaders`: tanpanya, halaman tidak dapat membaca `ETag` dari bagian yang dikirimnya, dan tidak dapat menyelesaikan upload.
- **Berikan aplikasi hanya apa yang digunakannya.** IAM policy dengan `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucket`, dan `s3:AbortMultipartUpload` pada kedua bucket sudah cukup, ditambah `s3:ListMultipartUploadParts` untuk `listUploadedParts()`. Pertahankan `s3:ListBucket`: tanpanya, S3 menjawab request untuk file yang tidak ada dengan `403` alih-alih `404`, dan `exists()` gagal alih-alih mengembalikan `false`. Untuk kredensial berumur pendek, berikan fungsi `credentials` yang mengembalikannya.
- **Enkripsi saat disimpan (at rest).** S3 mengenkripsi objek baru secara default; untuk kunci KMS milik Anda sendiri, atur `serverSideEncryption: 'aws:kms'` dan `kmsKeyId` pada disk. R2 selalu mengenkripsi.
- **Jaga agar link berumur pendek.** Lima menit sudah lebih dari cukup untuk link yang langsung diklik pengguna. Signed URL tidak dapat dicabut: tetap valid sampai kedaluwarsa (atau, pada S3, sampai kredensial yang menandatanganinya kedaluwarsa atau kehilangan akses), sehingga siapa pun yang mendapat link yang bocor dapat menggunakannya sampai saat itu.
- **Atur signing key per environment** untuk disk lokal (development dan CI), dari secret, dengan minimal 32 karakter, dan rotasikan dengan menaruh key baru di urutan pertama pada `keys`.
- **Jangan gunakan disk lokal di production.** File yang ditulis ke disk container hilang saat task diganti, dan instance lain tidak dapat membacanya. Gunakan S3, R2, atau object store lain (lihat [Gunakan S3 atau R2 di production](/application/file-storage#gunakan-s3-atau-r2-di-production)); disk lokal hanya untuk development dan pengujian, dan module mencatat peringatan saat startup ketika menemukannya dengan `NODE_ENV=production`.
- **Perlakukan setiap key yang dibuat dari input pengguna dengan hati-hati.** Key divalidasi di setiap disk (tanpa `..`, tanpa path absolut, tanpa karakter kontrol), sehingga input pengguna tidak dapat keluar dari disk, tetapi tetap dapat menamai file apa pun di dalamnya. Bangun key dari id yang Anda kendalikan, seperti yang dilakukan endpoint upload di atas.

#### Referensi

##### Opsi module

`StorageModule.forRoot()` menerima opsi-opsi berikut, dan factory `forRootAsync()` mengembalikan instance `default` dan disk. Class disk, `imports`, dan `isGlobal` berada di samping `useFactory`, `useClass`, atau `useExisting`. Opsi tersebut disediakan sebagai `STORAGE_MODULE_OPTIONS`.

| Opsi | Default | Deskripsi |
| --- | --- | --- |
| `disks` | tidak ada (wajib) | Disk berdasarkan nama: instance, atau class `StorageDisk` yang diinstansiasi oleh Nest, sehingga dapat melakukan inject. Lihat [Konfigurasi disk](/application/file-storage#mengonfigurasi-disk). |
| `default` | satu-satunya disk | Disk yang menjadi hasil resolve dari `StorageDisk` dan `storage.disk()`. Wajib jika terdapat lebih dari satu disk. |
| `imports` | tidak ada | Module yang export-nya di-inject oleh class disk. |
| `isGlobal` | `true` | Mendaftarkan `Storage`, `StorageDisk`, dan disk bernama secara global. |

##### Method disk

Setiap disk memiliki method, aturan key, dan error yang sama. Setiap method yang melakukan I/O menerima `signal` opsional, yaitu sebuah `AbortSignal`: pemanggilan akan di-reject dengan alasannya, dan `S3Disk` berhenti melakukan retry. Membatalkan setelah `get()` selesai akan mengakhiri stream `body` dengan alasan tersebut. Sebuah key adalah path relatif yang dipisahkan `/` dengan panjang maksimal 1024 byte UTF-8, tanpa segmen kosong, `.` atau `..`, backslash, atau karakter kontrol.

| Method | Deskripsi |
| --- | --- |
| `put(key, body, options)` | Menulis file secara atomik. Opsi: `contentType` (secara default disimpulkan dari ekstensi), `cacheControl`, `contentDisposition`, `metadata` (nilai string, total 2 KB), `contentLength`, `signal`. Menghasilkan `key`, `size`, `contentType`, dan `etag`. |
| `get(key, options)` | Metadata file beserta `body`-nya sebagai stream Node. `range` menerima `start` dan `end` inklusif, atau `suffix`. Juga `signal`. |
| `getBuffer(key, options)`, `getText(key, options)` | Seluruh isi file. Opsi: `signal`. |
| `stat(key, options)`, `exists(key, options)` | Metadata tanpa body, atau apakah file tersebut ada. Opsi: `signal`. |
| `delete(keys, options)` | Satu key atau sebuah array. Key yang tidak ada diabaikan. Opsi: `signal`; pembatalan berhenti di antara key dan mempertahankan yang sudah terhapus. |
| `list(options)`, `listAll(options)` | Satu halaman berisi `key`, `size`, `lastModified`, dan `etag` dalam urutan byte UTF-8, dengan `cursor`. Opsi: `prefix`, `cursor`, `limit` (hingga 1000, yang juga default), `signal`. `listAll()` melakukan iterasi pada setiap halaman. |
| `copy(from, to, options)`, `move(from, to, options)` | Di dalam disk yang sama, termasuk metadata. Opsi: `signal`; pembatalan hanya berhenti sebelum ada yang berubah. |
| `url(key)` | URL publik di bawah `publicUrl`. Melempar error jika tidak ada. |
| `signedUrl(key, options)` | Tautan unduhan. Opsi: `expiresIn` (default 15 menit, maksimal 7 hari), `filename`, `disposition`. Lihat [Menjaga invoice tetap privat](/application/file-storage#menjaga-invoice-tetap-privat). |
| `signedUpload(key, options)` | `url`, `method` (`PUT`), `headers`, dan `expiresAt` untuk unggahan langsung. Opsi: `contentType` (wajib), `contentLength`, `expiresIn`. Lihat [Mengunggah langsung ke storage dari aplikasi mobile](/application/file-storage#upload-langsung-ke-storage-dari-aplikasi-mobile). |

##### Disk

| Disk | Opsi |
| --- | --- |
| `LocalDisk` | `root` (wajib, dibuat saat startup), `publicUrl`, `signedUrls`. Untuk development dan pengujian. `path(key)` mengembalikan path absolut sebuah file. |
| `S3Disk` | `bucket` (wajib), `region`, `endpoint`, `forcePathStyle`, `credentials`, `prefix`, `serverSideEncryption`, `kmsKeyId`, `multipart`, `retry`, `timeout`, `batchDelete`, `fetch`, `publicUrl`. Lihat [Menggunakan S3 atau R2 di production](/application/file-storage#gunakan-s3-atau-r2-di-production). |
| `InMemoryDisk` | `publicUrl`, `signedUrls`. Untuk pengujian, dengan `keys()` dan `clear()`. Lihat [Pengujian](/application/file-storage#pengujian). |

`signedUrls` menerima `baseUrl`, yaitu route yang melayani URL tersebut, dan `keys`, yaitu key penandatanganan dengan panjang minimal 32 karakter. Key pertama digunakan untuk menandatangani, dan semuanya digunakan untuk verifikasi. Default `S3Disk`: `region` dari `AWS_REGION`, lalu `AWS_DEFAULT_REGION`, lalu `us-east-1`; kredensial dari `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, dan `AWS_SESSION_TOKEN`; `multipart` dengan `partSize` sebesar 8 MiB dan `concurrency` sebesar 4; `retry: 3`, dengan backoff dari 100 ms yang berlipat ganda hingga 20 detik, dengan full jitter; tanpa `timeout`; `batchDelete: true`.

##### Unggahan multipart S3

`S3Disk` juga memiliki method berikut, untuk unggahan yang dikirim klien secara bertahap per bagian. Disk lain tidak memilikinya. Setiap method yang melakukan I/O menerima `signal` opsional. Lihat [Mengunggah video besar secara bertahap](/application/file-storage#mengunggah-video-besar-secara-bertahap).

| Method | Deskripsi |
| --- | --- |
| `createMultipartUpload(key, options)` | Memulai unggahan dan menghasilkan `key` dan `uploadId`. Opsi: `contentType`, `cacheControl`, `contentDisposition`, `metadata`, dan `signal`, yang diterapkan pada file saat unggahan selesai. |
| `signedUploadPart(key, uploadId, partNumber, options)` | `url`, `method` (`PUT`), `headers`, dan `expiresAt` untuk satu bagian, bernomor 1 sampai 10.000. Opsi: `contentLength` (dari 1 byte sampai 5 GiB; tanpa opsi ini, ukuran bagian tidak dibatasi), `expiresIn`. Tidak membuat request. |
| `listUploadedParts(key, uploadId, options)` | Bagian yang sudah diunggah sejauh ini, berurutan: `partNumber`, `etag`, dan `size`. |
| `completeMultipartUpload(key, uploadId, parts, options)` | Menggabungkan bagian-bagian, yang diberikan sebagai `partNumber` dan `etag` dalam urutan apa pun, menjadi file pada `key`. Menghasilkan nilai seperti `put()`. |
| `abortMultipartUpload(key, uploadId, options)` | Membuang unggahan beserta bagian-bagiannya. Unggahan yang sudah tidak ada bukanlah error. |

##### Helper HTTP

| Helper | Opsi | Deskripsi |
| --- | --- | --- |
| `uploadToDisk(options)` | `disk` (sebuah nama atau instance, default-nya disk default), `contentTypes`, `detectContentType`, `contentTypeSampleBytes` (default 4 KiB, dari 1 byte sampai 64 KiB, memerlukan `detectContentType`), `cacheControl`, `key`, `metadata` | Sebuah storage engine untuk `FileInterceptor()`. `key` dan `metadata` adalah fungsi dari file dan request. `detectContentType(bytes, file)` mengembalikan tipe file yang tidak dikenali oleh deteksi bawaan, atau `undefined`, dan boleh mengembalikan promise. Lihat [Mengunggah foto produk](/application/file-storage#mengunggah-foto-produk) dan [Menerima CSV dan format teks lainnya](/application/file-storage#menerima-csv-dan-format-teks-lainnya). |
| `serveFile(disk, key, options)` | `res` (wajib), `req`, `disposition` (default `attachment`), `filename`, `cacheControl` | Mengalirkan file sebagai response, dengan dukungan `Range` dan `If-None-Match` jika `req` diberikan. |
| `serveSignedUrl(disk, options)` | `req`, `res`, `cacheControl` | Memverifikasi dan melayani URL unduhan bertanda tangan yang dilayani oleh aplikasi. Lihat [Melayani URL bertanda tangan di development](/application/file-storage#menyajikan-signed-url-saat-development). |
| `receiveSignedUpload(disk, options)` | `req`, `res`, `maxSize` | Memverifikasi URL unggahan bertanda tangan yang dilayani oleh aplikasi dan mengalirkan body `PUT` ke disk. `maxSize` membatasi unggahan yang ditandatangani tanpa `contentLength`. |
| `detectContentType(bytes)` | tidak ada | Tipe sebuah file dari 16 byte pertamanya: JPEG, PNG, GIF, WebP, AVIF, HEIC, atau PDF, selain itu `undefined`. Ini adalah deteksi bawaan yang dijalankan `uploadToDisk()`, dan tidak mengetahui apa pun tentang opsi `detectContentType`. |

##### Error

Setiap error mewarisi `StorageError`. Di luar helper HTTP, error tersebut bukan `HttpException`, sehingga petakan di kode Anda sendiri jika memiliki arti bagi API Anda.

| Error | `status` | Kapan |
| --- | --- | --- |
| `StorageFileNotFoundError` | 404 | `get()`, `stat()`, `copy()`, atau `move()` pada key yang tidak ada. Memiliki `key`. |
| `StorageInvalidKeyError` | 400 | Key yang melanggar aturan key. Memiliki `reason`. |
| `StorageBodyLengthError` | 400 | Body tidak sesuai dengan `contentLength`. Memiliki `expected` dan `received`. |
| `StorageRangeNotSatisfiableError` | 416 | Range yang dimulai setelah akhir file. Memiliki `size`. |
| `StorageKeyConflictError` | 409 | Disk lokal tidak dapat menyimpan `a` dan `a/b` sekaligus. |
| `StorageSignedUrlError` | 403 | URL bertanda tangan gagal diverifikasi. `reason` adalah `missing`, `invalid`, `expired`, atau `method`. |
| `StorageMultipartUploadError` | 404 atau 400 | `S3Disk` menolak apa yang dikirim klien untuk unggahan multipart: 404 untuk unggahan yang sudah tidak ada (`NoSuchUpload`), 400 untuk bagian yang tidak cocok dengan yang diunggah (`InvalidPart`, `EntityTooSmall`). Memiliki `code` dan `uploadId`. |
| `StorageServiceError` | tidak ada | Object store menolak atau gagal. Memiliki `code` (seperti `AccessDenied` atau `SlowDown`), `upstreamStatus`, `requestId`, dan `operation`. |
