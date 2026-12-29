### Interceptor

Interceptor microservice bekerja dengan cara yang sama seperti [interceptor biasa](/interceptors). Contoh berikut menggunakan interceptor dengan cakupan method yang diinstansiasi secara manual. Seperti halnya aplikasi berbasis HTTP, Anda juga dapat menggunakan interceptor dengan cakupan controller (yaitu, menambahkan decorator `@UseInterceptors()` di depan class controller).

```typescript
@@filename()
@UseInterceptors(new TransformInterceptor())
@MessagePattern({ cmd: 'sum' })
accumulate(data: number[]): number {
  return (data || []).reduce((a, b) => a + b);
}
@@switch
@UseInterceptors(new TransformInterceptor())
@MessagePattern({ cmd: 'sum' })
accumulate(data) {
  return (data || []).reduce((a, b) => a + b);
}
```

> info **Petunjuk** Interceptor global yang didaftarkan pada aplikasi HTTP utama tidak berlaku untuk microservice yang terhubung ke [aplikasi hibrida](/faq/hybrid-application) kecuali Anda mengatur opsi `inheritAppConfig`. Lihat [berbagi konfigurasi](/faq/hybrid-application#berbagi-konfigurasi).
