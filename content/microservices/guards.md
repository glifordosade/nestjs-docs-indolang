### Guard

Guard microservice bekerja dengan cara yang sama seperti [guard aplikasi HTTP biasa](/guards). Satu-satunya perbedaannya adalah guard tersebut harus melempar `RpcException` alih-alih `HttpException`. Ketika guard mengembalikan `false`, Nest melempar `RpcException` dengan pesan `Forbidden resource`.

> info **Petunjuk** Class `RpcException` diekspos dari package `@nestjs/microservices`.

#### Mengikat guard

Contoh berikut menggunakan guard dengan cakupan method. Seperti halnya aplikasi berbasis HTTP, Anda juga dapat menggunakan guard dengan cakupan controller (yaitu, menambahkan decorator `@UseGuards()` di depan class controller).

```typescript
@@filename()
@UseGuards(AuthGuard)
@MessagePattern({ cmd: 'sum' })
accumulate(data: number[]): number {
  return (data || []).reduce((a, b) => a + b);
}
@@switch
@UseGuards(AuthGuard)
@MessagePattern({ cmd: 'sum' })
accumulate(data) {
  return (data || []).reduce((a, b) => a + b);
}
```

> info **Petunjuk** Guard global yang didaftarkan pada aplikasi HTTP utama tidak berlaku untuk microservice yang terhubung ke [aplikasi hibrida](/faq/hybrid-application) kecuali Anda mengatur opsi `inheritAppConfig`. Lihat [berbagi konfigurasi](/faq/hybrid-application#berbagi-konfigurasi).
