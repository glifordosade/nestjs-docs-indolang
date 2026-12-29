### Operasi

Dalam istilah OpenAPI, path adalah endpoint (resource) yang diekspos oleh API Anda, seperti `/users` atau `/reports/summary`. Operasi adalah method HTTP yang digunakan untuk memanipulasi path tersebut, seperti `GET`, `POST`, atau `DELETE`.

#### Tag

Untuk melampirkan controller ke tag tertentu, gunakan decorator `@ApiTags(...tags)`:

```typescript
@ApiTags('cats')
@Controller('cats')
export class CatsController {}
```

OpenAPI 3.2 memperluas Tag Object sehingga tag dapat diorganisasikan ke dalam hierarki dan diberi anotasi petunjuk tentang bagaimana tag tersebut harus ditampilkan. Untuk mendeklarasikan hubungan ini, definisikan tag sejak awal dengan `DocumentBuilder` dan teruskan opsi `parent` dan `kind` ke `addTag()`:

```typescript
const config = new DocumentBuilder()
  .setOpenAPIVersion('3.2.0')
  .addTag('Animals', 'Everything about animals', undefined, { kind: 'nav' })
  .addTag('Cats', 'Cat operations', undefined, { parent: 'Animals' })
  .addTag('Dogs', 'Dog operations', undefined, { parent: 'Animals' })
  .build();
```

Opsi `parent` merujuk ke tag lain berdasarkan namanya. Opsi `kind` adalah string bebas yang dapat dibaca mesin yang memberi petunjuk tentang bagaimana tag tersebut harus digunakan, umumnya `nav`, `badge`, atau `audience`. Objek opsi yang sama juga menerima `summary`, yang merupakan field Tag Object OpenAPI 3.2 lainnya.

> warning **Peringatan** Field `parent` dan `kind` termasuk dalam Tag Object OpenAPI 3.2. Anda harus memanggil `setOpenAPIVersion('3.2.0')`. Jika tidak, dokumen yang dihasilkan tetap mendeklarasikan `openapi: 3.0.0`, dan validator yang ketat akan menolak field tersebut. Field hierarki hanya dapat didefinisikan melalui `DocumentBuilder.addTag()`. Decorator `@ApiTags()` mengabaikannya dan mencatat peringatan.

#### Header

Untuk mendefinisikan header kustom yang diharapkan sebagai bagian dari request, gunakan `@ApiHeader()`:

```typescript
@ApiHeader({
  name: 'X-MyHeader',
  description: 'Custom header',
})
@Controller('cats')
export class CatsController {}
```

#### Response

Untuk mendefinisikan response HTTP kustom, gunakan decorator `@ApiResponse()`:

```typescript
@Post()
@ApiResponse({ status: 201, description: 'The record has been successfully created.'})
@ApiResponse({ status: 403, description: 'Forbidden.'})
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
```

Nest menyediakan sekumpulan decorator **API response** singkat yang dibangun di atas `@ApiResponse()`, satu untuk setiap kode status umum. Di antaranya:

- `@ApiOkResponse()`
- `@ApiCreatedResponse()`
- `@ApiAcceptedResponse()`
- `@ApiNoContentResponse()`
- `@ApiMovedPermanentlyResponse()`
- `@ApiFoundResponse()`
- `@ApiBadRequestResponse()`
- `@ApiUnauthorizedResponse()`
- `@ApiNotFoundResponse()`
- `@ApiForbiddenResponse()`
- `@ApiMethodNotAllowedResponse()`
- `@ApiNotAcceptableResponse()`
- `@ApiRequestTimeoutResponse()`
- `@ApiConflictResponse()`
- `@ApiPreconditionFailedResponse()`
- `@ApiTooManyRequestsResponse()`
- `@ApiGoneResponse()`
- `@ApiPayloadTooLargeResponse()`
- `@ApiUnsupportedMediaTypeResponse()`
- `@ApiUnprocessableEntityResponse()`
- `@ApiInternalServerErrorResponse()`
- `@ApiNotImplementedResponse()`
- `@ApiBadGatewayResponse()`
- `@ApiServiceUnavailableResponse()`
- `@ApiGatewayTimeoutResponse()`
- `@ApiDefaultResponse()`

```typescript
@Post()
@ApiCreatedResponse({ description: 'The record has been successfully created.'})
@ApiForbiddenResponse({ description: 'Forbidden.'})
async create(@Body() createCatDto: CreateCatDto) {
  this.catsService.create(createCatDto);
}
```

Untuk menentukan model nilai kembali bagi sebuah request, buat sebuah class dan beri anotasi pada semua property-nya dengan decorator `@ApiProperty()`:

```typescript
export class Cat {
  @ApiProperty()
  id: number;

  @ApiProperty()
  name: string;

  @ApiProperty()
  age: number;

  @ApiProperty()
  breed: string;
}
```

Anda kemudian dapat menggunakan model `Cat` dengan property `type` dari decorator response:

```typescript
@ApiTags('cats')
@Controller('cats')
export class CatsController {
  @Post()
  @ApiCreatedResponse({
    description: 'The record has been successfully created.',
    type: Cat,
  })
  async create(@Body() createCatDto: CreateCatDto): Promise<Cat> {
    return this.catsService.create(createCatDto);
  }
}
```

Buka browser dan verifikasi model `Cat` yang dihasilkan:

<figure><img src="/assets/swagger-response-type.png" /></figure>

Alih-alih mendefinisikan response untuk setiap endpoint atau controller secara terpisah, Anda dapat mendefinisikan response global untuk semua endpoint menggunakan class `DocumentBuilder`. Ini berguna untuk response yang dapat dikembalikan oleh setiap endpoint di aplikasi Anda (misalnya, error seperti `401 Unauthorized` atau `500 Internal Server Error`).

```typescript
const config = new DocumentBuilder()
  .addGlobalResponse({
    status: 500,
    description: 'Internal server error',
  })
  // other configurations
  .build();
```

#### Unggah file

Untuk mendokumentasikan unggah file pada method tertentu, gunakan decorator `@ApiBody()` bersama dengan `@ApiConsumes()`. Berikut contoh lengkap menggunakan teknik [unggah file](/http/file-upload):

```typescript
@UseInterceptors(FileInterceptor('file'))
@ApiConsumes('multipart/form-data')
@ApiBody({
  description: 'List of cats',
  type: FileUploadDto,
})
uploadFile(@UploadedFile() file: Express.Multer.File) {}
```

Di mana `FileUploadDto` didefinisikan sebagai berikut:

```typescript
class FileUploadDto {
  @ApiProperty({ type: 'string', format: 'binary' })
  file: any;
}
```

Untuk menangani unggahan beberapa file sekaligus, definisikan `FilesUploadDto` sebagai berikut:

```typescript
class FilesUploadDto {
  @ApiProperty({ type: 'array', items: { type: 'string', format: 'binary' } })
  files: any[];
}
```

#### Ekstensi

Untuk menambahkan ekstensi ke suatu operasi, gunakan decorator `@ApiExtension()`. Nama ekstensi harus diawali dengan `x-` (jika tidak, decorator akan melempar error).

```typescript
@ApiExtension('x-foo', { hello: 'world' })
```

#### Lanjutan: `ApiResponse` Generik

Dengan [definisi mentah](/openapi/types-and-parameters#definisi-mentah), Anda dapat mendefinisikan schema generik untuk Swagger UI. Misalkan Anda memiliki DTO berikut:

```ts
export class PaginatedDto<TData> {
  @ApiProperty()
  total: number;

  @ApiProperty()
  limit: number;

  @ApiProperty()
  offset: number;

  results: TData[];
}
```

Kita melewati pemberian decorator pada `results`, karena kita akan menyediakan definisi mentah untuknya nanti. Sekarang, definisikan DTO lain, misalnya `CatDto`, sebagai berikut:

```ts
export class CatDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  age: number;

  @ApiProperty()
  breed: string;
}
```

Dengan ini, Anda dapat mendefinisikan response `PaginatedDto<CatDto>`:

```ts
@ApiOkResponse({
  schema: {
    allOf: [
      { $ref: getSchemaPath(PaginatedDto) },
      {
        properties: {
          results: {
            type: 'array',
            items: { $ref: getSchemaPath(CatDto) },
          },
        },
      },
    ],
  },
})
async findAll(): Promise<PaginatedDto<CatDto>> {}
```

Dalam contoh ini, response menggabungkan `PaginatedDto` (melalui `allOf`) dengan property `results` bertipe `Array<CatDto>`.

- `getSchemaPath()` mengembalikan path schema OpenAPI dari suatu model di dalam dokumen OpenAPI.
- `allOf` adalah kata kunci OAS 3 yang mencakup berbagai kasus penggunaan terkait pewarisan.

Terakhir, karena tidak ada controller yang merujuk ke `PaginatedDto` secara langsung, `SwaggerModule` belum dapat menghasilkan definisi model yang sesuai. Dalam kasus ini, Anda harus menambahkannya sebagai [model tambahan](/openapi/types-and-parameters#model-tambahan). Misalnya, gunakan decorator `@ApiExtraModels()` di tingkat controller:

```ts
@Controller('cats')
@ApiExtraModels(PaginatedDto)
export class CatsController {}
```

Jika Anda menjalankan Swagger sekarang, `swagger.json` yang dihasilkan untuk endpoint ini mendefinisikan response berikut:

```json
"responses": {
  "200": {
    "description": "",
    "content": {
      "application/json": {
        "schema": {
          "allOf": [
            {
              "$ref": "#/components/schemas/PaginatedDto"
            },
            {
              "properties": {
                "results": {
                  "type": "array",
                  "items": {
                    "$ref": "#/components/schemas/CatDto"
                  }
                }
              }
            }
          ]
        }
      }
    }
  }
}
```

Agar dapat digunakan kembali, buat decorator kustom untuk `PaginatedDto`:

```ts
export const ApiPaginatedResponse = <TModel extends Type<any>>(
  model: TModel,
) => {
  return applyDecorators(
    ApiExtraModels(PaginatedDto, model),
    ApiOkResponse({
      schema: {
        allOf: [
          { $ref: getSchemaPath(PaginatedDto) },
          {
            properties: {
              results: {
                type: 'array',
                items: { $ref: getSchemaPath(model) },
              },
            },
          },
        ],
      },
    }),
  );
};
```

> info **Petunjuk** Interface `Type<any>` dan fungsi `applyDecorators()` diimpor dari package `@nestjs/common`.

Untuk memastikan `SwaggerModule` menghasilkan definisi untuk model tersebut, decorator mendaftarkannya sebagai model tambahan dengan `ApiExtraModels()`, sama seperti yang kita lakukan sebelumnya untuk `PaginatedDto` di dalam controller.

Dengan ini, Anda dapat menggunakan decorator kustom `@ApiPaginatedResponse()` pada endpoint Anda:

```ts
@ApiPaginatedResponse(CatDto)
async findAll(): Promise<PaginatedDto<CatDto>> {}
```

Bagi alat pembuat client (client generation tools), pendekatan ini membuat cara menghasilkan `PaginatedDto<TModel>` untuk client menjadi ambigu. Cuplikan berikut adalah contoh hasil generator client untuk endpoint `GET /` di atas:

```typescript
// Angular
findAll(): Observable<{ total: number, limit: number, offset: number, results: CatDto[] }>
```

**Tipe nilai kembali** di sini bersifat ambigu. Untuk mengatasi masalah ini, tambahkan property `title` ke `schema` di dalam `ApiPaginatedResponse`:

```typescript
export const ApiPaginatedResponse = <TModel extends Type<any>>(
  model: TModel,
) => {
  return applyDecorators(
    ApiOkResponse({
      schema: {
        title: `PaginatedResponseOf${model.name}`,
        allOf: [
          // ...
        ],
      },
    }),
  );
};
```

Hasil generator client sekarang menjadi:

```ts
// Angular
findAll(): Observable<PaginatedResponseOfCatDto>
```
