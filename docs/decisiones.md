# Decisiones tomadas al implementar

Lo que el documento de especificación dejaba abierto y hubo que resolver para
poder escribir código, más las desviaciones respecto del diseño. Cada una dice
por qué, para poder revertirla con criterio.

## 1. La versión 1 no cobra con tarjeta

**Decisión del producto:** el único camino por el que entra dinero es un pago
manual que registra el staff del gimnasio (efectivo, Yape o transferencia).
Culqi entra después.

Consecuencias en el código:

- `nextBillingDate` **no avanza con el calendario**: avanza cuando entra un
  pago. Es siempre el inicio del primer periodo no pagado.
- La deuda se **deriva** del ledger con `computeReceivable`, nunca se guarda en
  una columna de saldo. Un saldo guardado se desincroniza del ledger y después
  nadie sabe cuál de los dos miente.
- El motor de reintentos (`planRetry`, tabla de códigos de Culqi) está escrito y
  con tests, pero **no está conectado a nada**: es la pieza que se enchufa
  cuando llegue el cobro con tarjeta. Lo que sí está activo hoy es el corte de
  acceso: `evaluateDelinquency` decide activa / en gracia / suspendida, y el
  check-in lo respeta.
- El diferencial prorrateado de un upgrade se crea como cargo `pending` para
  cobrar en mostrador, en vez de debitarse.

## 2. Preguntas abiertas del MD 8: configuración, no constantes

Ninguna se respondió por cuenta propia. Las dos que afectan el cálculo quedaron
como configuración del gimnasio, con las dos ramas implementadas y probadas:

| Pregunta | Cómo quedó |
|---|---|
| 8.1 Fecha de cobro: ¿aniversario o día fijo del mes? | `Tenant.billingDatePolicy`: `anniversary` o `fixed_day`. Con día fijo, el primer periodo se prorratea. Tope en día 28, para que el cobro no se corra en febrero. |
| 8.2 Exceso de cupo: ¿bloquear o cobrar clase suelta? | `Tenant.quotaOverflowPolicy`: `block` u `offer_drop_in`. El motor informa (`DenialReason.offerDropIn`); la decisión comercial es del gimnasio. |
| 8.3 Reserva de clases con aforo | No implementado. Cambia el alcance y sigue abierto. Los horarios sí se validan (`outside_schedule`), el aforo no. |
| 8.4 Matrícula inicial | El concepto existe como `ChargeType = 'enrollment'` y se cobra con monto libre en mostrador. No hay tarifa configurada por gimnasio porque todavía no se decidió si existe. |
| 8.5 Boleta electrónica SUNAT | Fuera de alcance. |
| 8.6 Multi-sede | La identidad global (`User` fuera del tenant) ya lo permite desde la primera línea. Un `Tenant` = un local. |

Además, deuda acumulada topada en `MAX_PERIODS_OWED = 3`: un alumno que
desapareció ocho meses no debe ocho mensualidades, dejó de ser alumno. Sin el
tope, el primer moroso antiguo genera una cifra absurda en pantalla y el dueño
deja de confiar en el número.

## 3. Zona horaria sin `Intl`

`Intl` no está garantizado en Hermes en todas las versiones de Android, y este
paquete corre en la app. `America/Lima` se resuelve con una tabla de offset fijo
(−300 minutos: Perú no aplica horario de verano desde 1994) y cualquier otra
zona cae a `Intl` si el runtime lo trae. La aritmética de fechas es entera y
pura, sin `Date`.

Por la misma razón el formateo de moneda y de fechas es propio: la moneda es
siempre PEN y el idioma siempre español, así que la tabla de locales no aporta
nada.

## 4. TOTP con HMAC inyectado

`@sinchi/shared` no trae criptografía: recibe la función HMAC como parámetro.
Así la misma función pura vale en Node (api), en el navegador (panel) y en
Hermes (app), donde se usa `@noble/hashes` porque es JS puro y no necesita
módulo nativo.

Se usa **HMAC-SHA256**, no SHA-1. El RFC 6238 permite las tres familias y aquí
el generador y el verificador son ambos nuestros, así que no hay
compatibilidad heredada que respetar. Los tests incluyen los vectores oficiales
del RFC con SHA-1 para comprobar el truncamiento dinámico.

**Pendiente de seguridad:** la validación offline en el dispositivo del staff
comprueba suscripción, día, cupo y horario, pero no la firma del código. Para
verificarla sin conexión el dispositivo tendría que cachear las claves de
verificación del padrón. Es viable, pero guardar N secretos en un equipo de
mostrador es una decisión aparte y no se tomó.

## 5. Desviaciones respecto del diseño

El diseño (`Sinchi App.dc.html`) trae 12 pantallas. Se implementaron 11 y se
agregó una:

| Pantalla | Estado |
|---|---|
| A1 Billetera | Implementada |
| A2 Mi QR | Implementada, con TOTP real rotando cada 30 s |
| A3 Plan y cupo | Implementada. La fila «Tarjeta · Visa ••••» se reemplazó por «Cómo pagas · En mostrador» |
| A4 Estado de pago | Implementada, **adaptada**: el cronograma de «intentos de cobro» con tarjeta se reemplazó por el que sí existe hoy (cobro → gracia → suspensión), y el botón de pago por «Mostrar mi QR en mostrador» |
| A5 Registrar tarjeta | **No implementada.** Es la pantalla de Culqi y la versión 1 no cobra con tarjeta |
| A6 Historial | Implementada |
| S1 Escáner | Implementada, con cámara real y escaneo simulado |
| S2 Validación OK | Implementada |
| S3 Rechazo con motivo | Implementada |
| S4 Marcado manual | Implementada |
| S5 Cobro en mostrador | Implementada. En la versión 1 es la pantalla que sostiene el negocio |
| S6 Offline y cola | Implementada |
| Ajustes | **Agregada.** Hacen falta dos interruptores reales: la apariencia —el diseño es de un solo tema y la app tiene dos (§17)— y el cambio de rol, que es el único camino para llegar al modo staff mientras no hay sesión |

Otras diferencias menores:

- **La marca de agua «SINCHI» no se anima.** El diseño la hace derivar de forma
  continua. Una animación infinita detrás de la pantalla que más se usa en la
  puerta gasta batería todo el turno.
- **Cambio de plan es pantalla propia**, no un salto directo. El diseño tiene el
  botón; la regla de prorrateo merece verse antes de confirmar.
- Los números de la maqueta (S/ 14 de diferencial, «2 de 3» en la semana 34) son
  ilustrativos. En la app salen del dominio y cambian con la fecha real.
- **`checkin_devices` ya no existe**, aunque la especificación la lista (MD 4.6,
  «Modo B»: tablet fija del local mostrando el QR que el alumno escanea). Esa
  parte nunca se construyó —el TOTP que la puerta usa es el de `users`— y lo
  único vivo de la tabla acabó siendo el token del turno del mostrador, que se
  retiró. Ver §11. Si el Modo B se construye, nacerá con las columnas que
  necesite.

## 6. Cosas que el diseño resolvió mejor que la especificación

Dos ideas del diseño que se subieron al dominio porque son producto, no
decoración:

- **El semáforo de cuatro niveles** (`ok` / `warn` / `alert` / `blocked`). La
  especificación pedía un motivo estructurado; el diseño mostró que además hace
  falta separar «pasa con aviso» de «hoy no» de «bloqueado». Ahora el nivel lo
  decide `@sinchi/shared`, no la pantalla, para que la app del alumno y la del
  staff no puedan discrepar de color sobre el mismo hecho.
- **Los textos del semáforo viven en `shared`** (`accessMessage`). Si el alumno
  lee «te queda 1 sesión» y el staff lee «cupo agotado», el que discute en la
  puerta es el recepcionista.

## 7. La clase gratis: la única puerta que abre desde afuera

Hasta aquí, todos los caminos de alta empezaban **dentro** del gimnasio: el
mostrador crea la ficha, o manda una invitación. Los dos nacen en el mostrador.
Quien instalaba la app por su cuenta llegaba a la pantalla del código de seis
dígitos y ahí se acababa el producto: un número que nadie iba a confirmar.

Ahora hay un directorio público (`GET /gyms`) y una reserva de clase gratis. Las
decisiones que lo sostienen:

- **Reservar NO exige ficha en ningún padrón.** Quien reserva es exactamente la
  persona que todavía no es de nadie. Pedirle el DNI para mirar un horario mata
  el alta antes de empezar, así que la reserva viaja con nombre y celular, que
  es lo único que el gimnasio necesita para atender a alguien el martes. Lo que
  sí exige es una cuenta —Google o correo, verificada por Firebase— porque sin
  ella la lista del mostrador se llena de reservas inventadas y deja de servir.
- **Nombre y celular se piden UNA vez, al crear la cuenta.** Viven en
  `account_claims` —no en `users`: todavía no hay ficha a la que atarlos— y la
  reserva los lee de ahí. Preguntarlos otra vez al reservar era la queja
  evidente: «si acabo de registrarme, ¿por qué me lo preguntas de nuevo?». Solo
  vuelven a aparecer si de verdad faltan, que es el caso de quien entró con
  Google sin llegar a escribir su celular.
- **La credencial es el ID token de Firebase**, igual que al aceptar una
  invitación. En la app se conserva en memoria mientras la cuenta está sin
  vincular: es lo único que tiene esa persona, y sin ello `/link` seguiría sin
  salida. No se persiste en el llavero — dura una hora y volver a entrar lo
  renueva.
- **Una clase gratis por persona y por gimnasio, contada por celular.** Por
  celular y no por cuenta porque volver a entrar con otra cuenta de Google es
  cuestión de un minuto, y el celular ya es la llave con la que el alumno se
  reconoce en el resto del sistema. La regla vive en un índice único parcial: el
  `select` previo del servicio no ve la reserva que otra petición está
  insertando en ese mismo instante.
- **Cancelar libera el cupo.** El índice solo mira las vigentes. Quien avisa que
  no puede el martes merece poder venir el jueves, y la fila cancelada se
  conserva para poder ver qué pasó.
- **El aviso al gimnasio va por correo**, al dueño. No hay canal de push
  todavía (sigue pendiente, igual que para la morosidad), y una reserva de la
  que el dueño se entera cuando ya pasó no sirve de nada. El fallo del correo no
  deshace la reserva: `notified_at` deja ver cuál sí salió, y la lista está en
  la app del mostrador de todas formas.
- **La clase de prueba puede tener PRECIO** (`tenants.trial_class_price_cents`,
  0 = gratis). Nació gratis porque el primer gimnasio la regalaba; el segundo la
  vende —Fa Meng Chuen cobra S/40 y esa clase suelta *es* su prueba—, así que la
  elección no es «la ofrezco o no» sino «cuánto cuesta». Con solo el interruptor,
  un local así tenía que quedarse fuera del directorio para no regalar su
  producto, que es lo contrario de lo que el directorio busca. Es columna propia
  y no `drop_in_price_cents` aunque a veces coincidan: uno lo paga el alumno que
  agota su cupo y otro quien viene a conocer el local, y regalar la primera y
  cobrar las siguientes es el caso más común de los dos. El precio se **congela**
  en la reserva, como el de la invitación.
- **El gimnasio puede no ofrecerla** (`tenants.trial_class_enabled`, por defecto
  sí). Un local que sale en el directorio y no deja probar desperdicia la visita,
  pero la decisión es comercial y es suya, así que se enciende y se apaga desde
  la app —pestaña «Clases gratis» del modo staff— y solo el dueño puede hacerlo:
  es del mismo orden que el precio de los planes. Una columna que solo se puede
  cambiar con un `UPDATE` a mano es lo mismo que no poder cambiarla.
- **Apagarla no cancela lo ya reservado.** Quien eligió venir el martes lo hizo
  con una promesa delante; borrarla por un cambio de política lo deja
  presentándose en un local que no lo espera. Lo que corta es lo de adelante: el
  gimnasio deja de ofrecer horas y una reserva nueva vuelve con `not_offered`.

Y lo que el gimnasio recibe con la reserva es **el nombre, el celular y un
enlace de WhatsApp**: es por donde se coordina de verdad en este mercado —
confirmar, mover la hora, explicar cómo llegar— y el dueño lee el aviso en el
móvil. Un chat propio dentro de la app resolvería lo mismo peor: exige presencia,
notificaciones push (que todavía no existen), moderación y que las dos partes lo
abran, mientras que WhatsApp ya está abierto en los dos teléfonos.

> **Revertido en §12.** El enlace de WhatsApp salió del correo y de la tarjeta de
> la reserva: el objetivo pasó a ser que la conversación ocurra dentro de Sinchi.
> El párrafo de arriba se conserva porque sus objeciones —push y moderación— son
> justo las que el chat tuvo que responder.

Lo que **no** hace, a propósito: no controla aforo. Una reserva de clase gratis
no ocupa plaza, así que MD 8.3 sigue abierto igual que antes. Con los números de
un dojo —una o dos pruebas por semana— cobrar el aforo aquí sería construir el
sistema de reservas entero para el caso menos frecuente.

---

## 8. El mes gratis del gimnasio, y qué pasa cuando termina

El esquema traía `saas_tier` y `charge_type = 'saas'` desde el primer commit,
pero nada leía `tenants.status` y ningún gimnasio tenía fecha de vencimiento:
**Sinchi era gratis para siempre sin quererlo**. Lo que faltaba no era la oferta
—esa se puede anunciar mañana— sino la mitad que la convierte en un negocio.

**Un mes gratis contado desde el alta.** La fecha sale de `advanceBillingDate`,
la misma función que mueve el cobro del alumno, así que el alta del 31 de enero
vence el 28 de febrero sin ningún caso especial. Es el dogfooding del MD 3: si el
motor de cobro recurrente falla, nos falla a nosotros primero.

**A los gimnasios que ya estaban, su mes empieza el día que esto se enciende**,
no desde su `created_at`. Kaizen y Fa Meng Chuen llevaban meses dentro:
arrancarlos ya vencidos por una fecha que nadie les comunicó es una conversación
fea por un backfill.

### Solo lectura, y la puerta nunca se cierra

Es la decisión que ordena todo lo demás. Vencido el mes y pasados 7 días de
gracia, el gimnasio impago pierde la capacidad de **crear futuro** —alumnos
nuevos, cobros nuevos, interesados nuevos— y conserva todo lo que ya tiene: el
check-in valida igual, el QR del alumno funciona igual, el padrón y el historial
siguen ahí y siguen siendo suyos.

Cortar la puerta era la opción con más palanca y es la que no se tomó. El
castigo caería sobre el alumno que **sí** le pagó a su gimnasio, en la puerta y
delante de todos, por una deuda que no es suya; y la reacción del dueño ante eso
no es pagar, es volver al cuaderno esa misma tarde. Lo que sí duele sin dañar a
nadie es no poder registrar el cobro del día: es la operación que el mostrador
hace todas las tardes.

Tres consecuencias que no son obvias y están en el código por escrito:

- **`POST /staff/sync` sigue abierta.** No crea nada: repite marcados y pagos que
  ya ocurrieron en el mostrador mientras no había wifi. Rechazarla borraría
  dinero ya cobrado en efectivo.
- **Marcar asistencia sigue abierto.** La puerta es el trabajo del día y no un
  alta: cortarla convertiría el modo solo lectura en el cierre del local, que es
  justo lo que se prometió no hacer.
- **Sale del directorio público.** Un local que no paga deja de recibir gente que
  le llega *por* Sinchi. Es la parte del corte que le cuesta algo al dueño sin
  costarle nada al alumno que ya entrena ahí. Las reservas ya hechas se respetan,
  mismo criterio que apagar la clase gratis.

El corte lo aplica un guard global **cerrado por defecto**: una ruta de escritura
nueva nace cortada y abrirla exige `@AllowedWhenReadOnly()`. Al revés, cada ruta
nueva regalaría el producto y el olvido no se notaría nunca, porque nada falla.

### Tablas propias, no `charges`

Dos razones que no se arreglan con un `ALTER`:

1. `charges.membership_id` es `NOT NULL`. Un cobro a Sinchi no tiene alumno
   detrás. Meterlo ahí exigiría inventar un tenant ficticio del que cada gimnasio
   fuera «alumno» — el tipo de modelo que se paga tres meses después. Por eso el
   `charge_type = 'saas'` que existía desde el principio nunca se pudo usar.
2. `charges` está bajo RLS por tenant. Esta relación no es del gimnasio: es de
   Sinchi **con** el gimnasio. Que el cliente lea su propia fila está bien; que el
   aislamiento la trate como dato suyo, no.

`saas_subscriptions` va fuera de `TENANT_SCOPED_TABLES`, igual que `tenants`: el
mismo modelo de confianza que la tabla a la que apunta, y el job diario tiene que
recorrerlas todas.

### La idempotencia es el número de operación, no el periodo

Registrar un pago **adelanta** la fecha de cobro. Así que anotar dos veces la
misma transferencia —lo que pasa cuando dos personas atienden el mismo correo del
banco— no chocaría contra el índice por periodo: apuntaría al mes siguiente y
pasaría, cobrándole dos meses por un solo depósito. Lo para
`saas_charges_reference_once`, que juega el mismo papel que `client_id` en la
cola offline del mostrador.

### Lo que no se construyó

**Pantalla para cobrarle al gimnasio.** Con tres gimnasios, quien cobra es una
persona mirando el correo del banco una vez al mes: `npm run saas:pay`. Una
pantalla es trabajo que se tira el día que entre Culqi.

**Cobro automático con tarjeta.** Misma decisión que con el alumno (§1): el
gimnasio paga por transferencia o Yape y alguien lo registra. El corte por impago
—que es lo que sostiene el negocio— funciona completo sin pasarela.

**Aviso al dueño por correo o push antes de vencer.** Falta el mismo canal que
falta para la morosidad del alumno. Lo que sí existe desde el primer día es la
cuenta atrás visible en el modo staff: un mes gratis del que el dueño se entera
el día que se corta es un cliente que se va enojado, no uno que paga.

---

## 9. El plan gratis, el alta desde la app y los códigos

### Hasta 10 alumnos no se paga nada

No es una promoción ni una prueba: es el precio de un local pequeño, para
siempre. Un dojo que empieza con seis alumnos no tiene con qué pagar S/ 149 —y
tampoco tiene con qué llevar un cuaderno bien—, así que cobrarle desde el primer
día lo deja fuera cuando lo que queremos es que crezca **dentro**.

La consecuencia ordena todo el motor: **un gimnasio del plan gratis no se puede
cortar**. No debe nada, así que no hay fecha que se le pase, y `evaluateSaas` lo
resuelve antes que cualquier otra regla. Por eso el escalón es un campo
obligatorio de su entrada y no un opcional con valor por defecto: si faltara, un
local de seis alumnos acabaría en solo lectura por una deuda de cero soles.

**Cruzar los 10 no corta a nadie de golpe.** Un gimnasio con un año gratis a la
espalda tiene su fecha de cobro un año atrás; mirarla tal cual lo dejaría cortado
el mismo día que creció, que es la peor forma posible de cobrarle a alguien por
primera vez. El trabajo diario le da un mes por delante — el mismo que tuvo al
darse de alta — y respeta cualquier código que hubiera canjeado siendo pequeño.

Se acepta a sabiendas que alguien podría bajar de 10 y volver a subir para
repetirlo. Con estos números eso es dar de baja alumnos de verdad en su propio
padrón para ahorrar S/ 149, y se ve en la lista.

**El escalón se deriva del padrón**, no de lo que el dueño declaró al
registrarse: esa columna se fija una vez y nadie la vuelve a tocar, así que un
dojo que creció de 40 a 200 alumnos seguiría pagando el escalón más barato para
siempre. Se cachea en `saas_subscriptions.tier` y lo refresca el trabajo diario:
así el guard no cuenta alumnos en cada escritura, y —más importante— la franja
que ve el dueño y el corte que aplica el guard cuentan siempre lo mismo.

### El alta de un gimnasio vive en la app, no en un script

Hasta aquí un gimnasio solo podía nacer de `db:seed:kaizen`. Eso servía para los
tres primeros clientes y no sirve para una oferta: quien escucha «el primer mes
es gratis» en un dojo el martes tiene que poder empezar el martes.

Es la única ruta pública que crea un tenant, así que la fricción no es
burocracia: es lo único que separa un padrón real de una tabla de pruebas.

- **Cuenta de Google verificada**, igual que para reservar una clase gratis. Vale
  también la de quien ya entrena en otro gimnasio: el dueño de un dojo puede ser
  alumno de otro, y `resolveOwner` engancha el local a la identidad que ya existe
  en vez de duplicarla. La app tardó en permitirlo —firmaba el alta con una
  credencial que solo existe para quien no tiene ficha en ningún padrón, así que
  esa persona llenaba el formulario entero para chocar con un 401 en el último
  toque—; ahora la acuña del refresh token de Firebase, que se guarda en los dos
  casos. La única vía sin salida es entrar por el código de 6 dígitos, que no
  deja ninguna credencial, y eso se dice en la primera pantalla.
- **RUC opcional, y comprobado de verdad si lo dan.** Empezó siendo obligatorio
  con la columna en `NOT NULL`, y lo que produjo fue lo contrario de lo que
  buscaba: este mismo repo se lo saltó tres veces —Kaizen y Fa Meng Chuen con
  `'PENDIENTE'`, el gimnasio de revisión con un `'20000000000'`—, que es la
  señal de que la regla no se podía cumplir. Un `NOT NULL` que se satisface con
  un placeholder no protege el dato: obliga a falsificarlo y deja la columna
  llena de cadenas que parecen un RUC y no lo son. Fuera del repo es el profesor
  que arranca con doce alumnos y saca el RUC cuando empieza a facturar: se le
  ponía un trámite de SUNAT delante de apuntar a su primer alumno.

  Lo que no cambió es la comprobación del que **sí** se escribe: dígito
  verificador de verdad y no solo longitud —un tipeo cambia un dígito y siguen
  siendo once—, porque lo que entre ahí sale después en las boletas. Opcional no
  es «vale cualquier cosa»: vale no darlo, o darlo bien. Ver
  `0018_el_ruc_puede_esperar`.
- **Hasta cinco locales por persona.** Empezó siendo uno —«multi-sede es el
  escalón de S/ 499 y una conversación, no un botón»— y se abrió: el caso que
  bloqueaba es corriente, el profesor que lleva la escuela de una universidad
  con alumnos becados y aparte cobra sus clases por su cuenta. Son dos padrones
  y dos cajas, y meterlos en un local obliga a leer el dinero de los dos sumado.

  No se pierde plata al permitirlo: `tierFor` calcula el escalón **por local**
  contra su padrón real, así que dos locales pagan dos escalones y una selección
  de diez becados cae en el plan gratis. Lo único que cada local nuevo regala es
  su mes gratis, y el tope está por eso — es un freno al abuso, no un escalón
  comercial.

Esa última comprobación se escribió mal la primera vez: preguntaba por `staff` en
SQL crudo creyendo que eso esquivaba las políticas. No las esquiva —RLS aplica al
rol, no al estilo de la consulta— así que devolvía cero filas y **no se disparaba
nunca**. La misma persona podía crear gimnasios sin límite y nada fallaba. Lo
encontró la prueba de punta a punta, no el typecheck. Hoy el límite es cinco en
vez de uno, pero se cuenta igual y por el mismo camino.

El código de promoción va **al final y fuera de la transacción**: si está mal
escrito, el gimnasio queda creado igual y la app dice por qué no se aplicó.
Perder un alta por un tipeo en un campo opcional sería cambiar un cliente por una
promoción.

### Los códigos mueven la fecha, no el precio

Un código no descuenta el importe: adelanta `free_until`. Así el motor de cobro
sigue sin saber que las promociones existen, y lo único que cambia es una fecha.
Un descuento sobre el importe habría obligado a tocar el prorrateo, que es
justamente lo que no conviene tocar por una campaña.

**El tope de usos no se comprueba en el código.** Vive en un `CHECK` y en un
`UPDATE ... WHERE redeemed_count < max_redemptions`: dos gimnasios canjeando el
último uso en el mismo segundo leen los dos «9 de 10» y los dos entrarían con un
`if`. La otra mitad es el índice único por `(código, gimnasio)`, sin el cual un
solo gimnasio podría gastar los diez usos.

El canje **cuenta desde lo último que el gimnasio ya tiene cubierto**, no desde
`free_until` a secas: quien ya pagó un mes no puede recibir de regalo un periodo
que ya compró. Y si esa fecha ya pasó, cuenta desde hoy — si no, un gimnasio
cortado canjearía un código y seguiría cortado, que es justo lo que el código
venía a arreglar. Por eso `POST /staff/promo` sigue abierta en solo lectura: que
el corte bloqueara la forma de levantarlo sería una trampa.

### Un gimnasio nace sin tarifas, y eso es la respuesta, no el problema

**Un gimnasio recién creado no tiene planes**, y sin planes no puede inscribir a
nadie: `POST /staff/members` exige `planId`. Durante un tiempo eso fue un agujero
de verdad —los planes solo los ponía el script de siembra— y se intentó tapar dos
veces por el lado equivocado, sembrando precios que el local no había decidido.

Las dos salieron mal por la misma razón: **un gimnasio no tiene UN precio.** Cobra
distinto por 2 y por 3 veces por semana, y a menudo distinto por modalidad —tai
chi, sanda, lucha—. Cualquier cifra que pusiéramos nosotros, o que le
obligáramos a resumir en el formulario del alta, acababa publicada en el
directorio con su nombre encima.

Lo que faltaba no era una tarifa por defecto, era la pantalla: `/plans` con su
caso vacío («no tienes ningún plan activo; sin planes no puedes inscribir a
nadie») y el botón de escribir la primera. Con ella, `plans` vacía es un estado
honesto y de un solo paso, y el alta aterriza ahí en vez de en el padrón.

Lo que sí hubo que arreglar es lo que ese estado rompía en silencio: el alta de
un alumno pintaba cero tarifas como «Trayendo los planes del gimnasio…» —porque
`useGymPlans` devolvía `[]` mientras cargaba Y cuando no había ninguna—, así que
un local nuevo se leía como un cargando eterno. Es el mismo defecto que el botón
mudo: una pantalla que no dice por qué no puede seguir.

### Y lo que no se puede hacer con Apple Pay

Cobrar la suscripción **dentro de la app** cae en la regla 3.1.1 de la App Store
y exige In-App Purchase, no Apple Pay — que es para bienes y servicios que se
consumen fuera. El IAP se lleva 15–30%, que es volver a tener un porcentaje justo
después de haber decidido en el MD 2 no tenerlo, y encima uno que no se negocia.

El camino es el que ya sigue Sinchi: **el cobro ocurre fuera de la app**. El dueño
paga por transferencia hoy, y mañana en una página de Culqi donde Apple Pay y
Google Pay sí funcionan como billeteras de tarjeta. La app solo refleja el estado.

---

## 10. La biblioteca: lo que el gimnasio enseña sin abrir la puerta

Hasta aquí, todo lo que un gimnasio vendía en Sinchi exigía que la persona
ESTUVIERA ahí: la mensualidad, la clase suelta, el seminario. Las rutinas son lo
primero que vale sin cruzar el umbral — el «día de pecho» con sus videos, el
uchimata explicado paso a paso, el calentamiento de hombro.

### La visibilidad va por rutina, no por gimnasio

Es la decisión que se pidió y es la correcta: **la misma escuela necesita las
dos**. Una rutina pública es un anuncio —la abre cualquiera desde el directorio,
sin cuenta, y es lo que hace que alguien elija ESTE dojo entre cinco— y una de
alumnos es media razón para seguir pagando la mensualidad. Un gimnasio que solo
pudiera publicar hacia fuera regala su trabajo; uno que solo pudiera guardarlo no
lo usa nunca para traer gente.

Por eso el interruptor está en la lista, a un toque, y no enterrado en el editor:
el dueño publica el uchimata para atraer, ve que funciona y decide guardarse la
serie entera. Cambiar de opinión es el caso normal, no la excepción.

El valor por defecto es `members`. De los dos errores posibles, publicar sin
querer hacia todo internet es el que no se deshace.

### El muro está en la api, no en la pantalla

Filtrar en la app sería decorativo: el JSON viaja igual y basta un proxy para
leerlo. Así que la api **nunca entrega la dirección de un video ni las
instrucciones a quien no tiene acceso**. Lo que sí entrega es un anzuelo —título,
de qué va, cuántos pasos— con `unlocked: false` y 200, no 403: es la única
pantalla del producto donde alguien de fuera está mirando algo que quiere, y ahí
el motivo del rechazo ES el argumento de venta. En la ficha del gimnasio pasa lo
mismo un nivel más arriba: se enseñan las públicas y se CUENTAN las de alumnos
—«hay 2 rutinas más solo para sus alumnos»— sin dar los títulos.

Un borrador es distinto: fuera del local responde 404. No hay nada que vender de
algo que el gimnasio todavía no escribió.

### La deuda no cierra la biblioteca; la baja sí

Al moroso ya se le cierra la puerta, y esa es la palanca que cobra. Quitarle
además el video no recupera un sol —servirlo no le cuesta nada al gimnasio— y le
quita justo lo único que lo mantiene atado a la escuela mientras junta la plata.
Un alumno suspendido por mora sigue viendo todo.

Lo que sí la cierra es darse de baja: quien se fue dejó de ser alumno. Y «ser
alumno» se mide por la SUSCRIPCIÓN, no por `memberships.status` — esa columna
existe y engaña, porque nada en el producto la pone en `inactive`. Mirarla habría
dejado la biblioteca abierta para siempre a quien se dio de baja, y el fallo
habría sido mudo.

### Se sube el archivo, y también se acepta un enlace

Las dos formas conviven porque los dos gimnasios existen. El dojo con canal de
YouTube ya tiene su material subido, y obligarlo a repetirlo sería trabajo por
nada; el profesor que graba en el tatami con el celular no tiene canal ni ganas
de abrirlo, y sin subida no tenía forma de publicar nada. Lo que se ofrece
primero es subir, porque es lo que más gente puede hacer.

Nunca los dos a la vez, y lo fuerza un `CHECK` en la base: con los dos puestos
hay dos videos para el mismo sitio y quien lee decide cuál gana, que es como el
alumno y el dueño acaban mirando cosas distintas.

**El archivo no pasa por la api.** Se firma una URL y el teléfono sube directo al
bucket. Meter 300 MB por un proceso de Cloud Run con 512 MiB y 30s de timeout es
la forma conocida de tumbar la api con una sola subida, y encima se pagaría el
tráfico dos veces. El tope de tamaño va firmado en las cabeceras, así que lo
aplica el almacenamiento y no una comprobación del cliente — que no es ninguna. Y
«ya subí» no se cree: se le pregunta al almacenamiento cuánto pesa el objeto.

**Subir es lo que hace exclusivo el contenido de alumnos.** Un video «solo para
alumnos» en YouTube oculto lo ve cualquiera que tenga la dirección: eso no es un
muro, es una puerta sin cartel. Un objeto privado del bucket solo se sirve con una
URL firmada que caduca en dos horas, y la api solo la firma después de pasar
`checkRoutineAccess`. Con un enlace, la exclusividad era una promesa; con archivo
propio, es una propiedad del sistema.

Lo que hay que seguir diciendo en voz alta: quien pega un enlace de YouTube sigue
teniendo la limitación de siempre, y por eso el editor lo dice donde se decide
—«un enlace de YouTube lo ve cualquiera que lo tenga; un video subido solo lo ve
quien tú decidas»— en vez de esconderlo en la documentación.

**Y lo que cuesta es servirlo, no guardarlo.** Guardar un GB son centavos al mes;
que cien alumnos miren tres veces un video de 100 MB son 30 GB de salida a
$0,12/GB. Las dos palancas —el tope por video, hoy 300 MB, y cuántos videos
publica un gimnasio— están juntas y en el dominio, para que el día que apriete no
haya que ir a buscarlas. Sin `VIDEO_BUCKET` la subida queda apagada y la
biblioteca funciona entera con enlaces: un despliegue sin bucket degrada, no
rompe.

### El video se ve dentro de la app

Un enlace que echa a la persona a YouTube rompe justo lo que hace útil una rutina:
mirar diez segundos, leer la explicación del paso y volver a mirar. Así que el
reproductor aparece EN SU SITIO, con la instrucción debajo.

Hay dos reproductores porque hay dos clases de video, y cuál toca lo decide el
dominio (`VideoLink.playback`), no la pantalla:

- **el archivo** —lo subido, y cualquier `.mp4`— va con el reproductor nativo:
  pantalla completa de verdad y control de velocidad, que para una técnica de
  judo a 0.5x vale más que cualquier otra cosa;
- **YouTube y Vimeo** no sirven el archivo, así que se embebe su reproductor en
  un `WebView`. Cargarlo a pelo no funciona: YouTube lo trata como una petición
  sin origen y contesta «Error 153» en vez del video. Hay que servirlo dentro de
  una página con `baseUrl`.

Sobre el embebido hay que ser honesto: depende de permisos que no controlamos —el
dueño del video puede prohibirlo— y **el simulador de iOS no lo reproduce nunca**.
Por eso el reproductor lleva encima nuestro propio botón para abrirlo fuera, y no
se intenta detectar el fallo para caer solo: la tarjeta de error se pinta dentro
del iframe, en otro origen, y no se puede leer. Ofrecer la salida siempre es más
honesto que fingir que sabemos si falló.

Los enlaces se guardan **canónicos**: dos dueños pegan el mismo video, uno desde
el móvil y otro desde el navegador con la lista de reproducción y el segundo por
el que iba detrás, y sin normalizar son dos cadenas distintas para el mismo video
y el `?t=42` arranca la técnica por la mitad. Una dirección de un sitio conocido
de la que no se saca un id —un canal, una lista, un tipeo— se rechaza en vez de
guardarse como enlace genérico: aceptarla escondería el error hasta el día en que
un alumno toca la técnica y YouTube le contesta que el video no existe.

### Las series van en texto libre

«4 series de 12» y «5 minutos de uchikomi con el compañero» son la misma casilla
para quien la escribe. Modelarla con campos `sets` y `reps` sirve al gimnasio de
pesas y deja al judoca rellenando repeticiones que no significan nada en su
deporte. Sinchi no cuenta series; las dice.

---

## 11. Lo que se retiró, y por qué

Borrar una función bien construida es una decisión, y merece quedar escrita igual
que construirla.

### El turno del mostrador: token de equipo + PIN

El dueño registraba la tablet del mostrador y cada recepcionista abría su turno
con un PIN de 4-6 dígitos, para una sesión de 12 horas. El razonamiento era
correcto y sigue siéndolo **para el gimnasio que lo necesita**: si la tablet es
compartida y los turnos rotan, cerrar y abrir sesión de Google en cada cambio
termina en «dejemos la de Ana abierta», y ahí `recorded_by` deja de decir la
verdad sobre quién marcó y quién cobró.

**Ese gimnasio no está en esta red.** Los locales reales son dojos pequeños donde
el profesor ES la recepción, y entra con su propia cuenta desde su teléfono. La
función costaba dos rutas públicas, un registro de equipos, hasheo scrypt con
bloqueo por intentos, una excepción de RLS y la tabla `checkin_devices` entera —
todo para un caso que nadie ejercía.

Lo que lo hizo seguro de borrar es que **era una cuarta puerta, no la única de
recepción**: quien tiene fila en `staff` entra con Google o con su correo, y
`issueForUser` le da sesión de `front_desk` leyendo esa fila. No dejó a nadie
fuera.

Lo que se perdió, dicho en voz alta: en una tablet compartida ya nada obliga a
cada persona a identificarse, y la sesión de recepción dura 7 días en vez de 12
horas. Se decidió aceptarlo, no ignorarlo. Si entra un gimnasio con recepción
rotando de verdad, esto vuelve — y el razonamiento de por qué un PIN pedía scrypt
y un token de 32 bytes no, está en el historial (`hashPin`), sin que haya que
deducirlo otra vez.

Migración `0019_fuera_el_turno_del_mostrador`. Con ella se fue también
`checkin_devices`, que nació para el «Modo B» del MD 4.6 —tablet fija mostrando
el QR del local— y nunca se construyó: su `totp_secret_encrypted` no lo leía
nadie, el TOTP que la puerta usa de verdad es el de `users`. Si el Modo B se
construye, nacerá con las columnas que necesite en vez de heredar las que
sobraron de otra cosa.

---

## 12. El chat de Sinchi: la conversación se queda en la app

§7 eligió WhatsApp para coordinar la clase de prueba. Se revierte por una
decisión de producto, no técnica: **el objetivo es que el alumno y el gimnasio se
queden en Sinchi el mayor tiempo posible**, y el enlace `wa.me` los sacaba a los
dos justo en el momento de más interés —la primera pregunta, la clase de mañana,
la duda con el cobro—. Lo que se habla fuera no vuelve, y un gimnasio que
coordina por WhatsApp aprende que Sinchi es la lista y WhatsApp la relación.

Por eso el chat **reemplaza** al enlace y no convive con él: la tarjeta de la
reserva del mostrador dice «Escribirle» donde antes abría WhatsApp, y el correo
de la reserva manda a la app. Dos canales para lo mismo es elegir el de fuera.

Y había gente que ni siquiera tenía ese enlace: el curioso del directorio que
todavía no reservó nada —«¿hay clases de noche?, ¿cuánto cuesta el mes?», que es
el primer paso de casi toda inscripción— y el alumno de casa con una duda que
sale de datos que están en Sinchi.

### Un hilo por persona y por gimnasio

No uno por pregunta. Un dojo de sesenta alumnos no tiene a nadie que administre
una bandeja con hilos duplicados de la misma persona. Lo que cambia según desde
dónde se escribe —curiosidad, clase de prueba, mensualidad, clase suelta, evento—
queda en `topic`, que se **congela** con el primer mensaje igual que `class_name`
en la reserva: quien preguntó de curioso en enero y se inscribió en marzo no
convierte en «consulta de alumno» lo que escribió entonces. Si es alumno HOY lo
dice el padrón, y la bandeja lo pinta aparte (`membershipId`).

Quien escribió antes de tener ficha y después se inscribe sigue en el mismo hilo:
se busca por identidad **y** por cuenta de Firebase, igual que las reservas, y al
conocerse su identidad se escribe en la fila.

### Escribe cualquiera con cuenta, con dos frenos

- **Cuenta de Google verificada**, como para reservar. Sin cuenta detrás la
  bandeja se llena de mensajes de nadie. Nombre y celular solo al **abrir** el
  hilo, y solo si no tiene ficha.
- **Racha sin respuesta** (`MAX_UNANSWERED = 5`). Al quinto mensaje seguido sin
  que el gimnasio conteste, se espera. Cinco y no uno porque el saludo, la
  pregunta y el «ah, y otra cosa» son tres mensajes y una sola consulta.
  Contestar la pone a cero. Era la objeción de moderación de §7.
- Un gimnasio **fuera del directorio** no abre canal con desconocidos, pero sí con
  quien tiene ficha: cortarle el canal a quien pagó por lo que su gimnasio le
  deba a Sinchi es la misma injusticia que cerrar la puerta.

Las tres viven en `checkMessageDraft`, con su motivo, y la corre la app antes de
dejar enviar. El rechazo es un 400 con `{ code, message }`.

### Sin push: un correo por tanda

Era la otra objeción de §7, y sigue siendo cierta: un chat del que nadie se
entera es un buzón que nadie abre. Mientras no haya push, cada mensaje nuevo
avisa por correo al otro lado —al dueño, o a la persona si dejó correo—, pero
**uno por tanda**: si ya salió un aviso por el primer mensaje sin leer, los
siguientes no mandan otro hasta que el hilo se abra. Sin eso, tres mensajes
seguidos son tres correos idénticos y el dueño aprende a ignorarlos. El correo
lleva el texto y ningún enlace para contestar fuera: la respuesta se escribe en
la app.

Con el hilo abierto la app vuelve a preguntar cada pocos segundos. No es tiempo
real, y para una conversación con un dojo no hace falta: websockets sin push
resuelven la mitad del problema a cambio de mantener conexiones que el móvil
cierra en cuanto se bloquea la pantalla.

### Lo no leído se deriva

Como el cupo semanal: se guarda **hasta dónde leyó** cada lado y se cuenta lo que
llegó después. Un contador se desincroniza y deja un «3» eterno sobre una bandeja
vacía. La marca se escribe con la hora del último mensaje **visto**, leída de la
base: Postgres guarda microsegundos y `Date` no, y una marca un pelo anterior al
mensaje lo dejaba sin leer para siempre (lo encontró el e2e).

### Contestar no se corta en solo lectura

`POST /staff/conversations/:id/messages` lleva `@AllowedWhenReadOnly()`.
Responderle a un alumno no crea nada que Sinchi cobre, y dejarlo sin respuesta
porque su gimnasio nos debe castiga a quien no debe nada.

### La base

- `messages` apunta al hilo con una **clave foránea compuesta** `(conversation_id,
  tenant_id)`: un `tenant_id` mal puesto no puede meter un mensaje en la bandeja de
  otro gimnasio.
- La política de `messages` es la excepción a «sin subconsultas» de 0001: un
  mensaje se ve si se ve su hilo. Copiar `user_id` y `firebase_uid` en cada mensaje
  eran dos columnas más que mantener sincronizadas el día que la persona se
  inscribe.
- `conversations.user_id` es **ON DELETE CASCADE**, no SET NULL: con SET NULL,
  borrar a quien escribió sin cuenta de Firebase viola `has_account` y el borrado
  entero falla. Es lo que hoy le pasa a `trial_bookings` al resetear la siembra
  cuando un usuario sembrado reservó con sesión en un gimnasio que no es de la
  siembra. Ese caso queda abierto; el de aquí nace bien.

### Lo que no hace

- **No es tiempo real** ni tiene push (arriba).
- **No adjunta** fotos, audios ni ubicación. Texto.
- **No hay chat entre alumnos**, ni grupos, ni difusión a todo el padrón. El
  mostrador escribe primero solo a alguien concreto: desde la reserva de prueba o
  desde la ficha del alumno.
- **No pagina** más atrás de los últimos 200 mensajes de un hilo.
- **«Clase privada» no existe** como producto reservable. Lo que se reserva hoy es
  la clase de prueba y la plaza de un evento; la conversación sobre una clase
  particular entra por `drop_in` o `general` hasta que exista.

---

## 13. Desde el directorio también se viene a una clase suelta, y se inscribe uno

Lo encontró Mathyu usando la app: en un gimnasio **sin clase de prueba**, la ficha
del directorio no dejaba hacer nada. Quien ya había decidido entrenar ahí
—pagando una clase, o inscribiéndose— solo podía presentarse sin avisar, y el
gimnasio no se enteraba de que venía. §7 construyó la única puerta que abre desde
afuera, y la hizo de un solo tamaño.

### Las tres son la misma reserva

Prueba, clase suelta e inscripción se piden igual —eligiendo una clase con fecha,
que es lo que el mostrador puede preparar— y viven en la misma fila con un
`kind`. Lo que cambia es lo que pasa en el mostrador: la prueba se marca, la clase
suelta se cobra y la inscripción se convierte en ficha. Tres tablas habrían
repetido tres veces reservar, mover, cancelar, la lista del mostrador y la
política de RLS.

Por eso `trial_bookings` pasó a llamarse `class_bookings` (migración 0021)
**antes** de ensancharse (0022): con el nombre viejo, contar pruebas contaría
inscripciones. Conservan su nombre las rutas `/trials` —las llaman apps ya
instaladas, y sin `kind` siguen siendo la prueba— y `app_trial_account()`, que
nombra la cuenta sin ficha y abre también eventos y chat. «Una por gimnasio» era
regla de la prueba y se quedó en la prueba: sus índices únicos filtran por `kind`.

### Qué se ofrece sale de los precios, no de interruptores

`bookingOffer` lo deduce de lo que el dueño ya escribió: la prueba, de su
interruptor; la clase suelta, del precio por clase; la inscripción, de sus
mensualidades. Un interruptor por cada una sería pedirle que diga dos veces lo
que dijo al poner precios, y el día que no coincidieran el directorio ofrecería
algo que el mostrador no sabe cobrar. Apagar la prueba ya no quita las horas de
la ficha si el gimnasio vende lo demás.

El precio de la clase suelta es el del plan `drop_in` si lo hay —es el precio de
quien no tiene mensualidad, que es quien llega por el directorio— y si no,
`drop_in_price_cents`, que es lo que la ficha ya anunciaba como «Clase suelta».
Una suelta a cero no se vende: eso es una prueba, con su propia regla. La
inscripción ofrece solo mensualidades: un plan `drop_in` desde el directorio ES la
clase suelta, y dos botones para lo mismo obligan a elegir entre iguales.

### La inscripción no crea la ficha al reservar

Es la decisión que ordena el resto, y Mathyu la pidió con un caso: quien dice
«empiezo el martes» y aparece el jueves **empieza a deber el jueves**. Si reservar
creara la membresía, la mensualidad correría desde un martes en que no estuvo, y
quien no aparece nunca quedaría en el padrón como moroso y contando para el
escalón del gimnasio. Además `users` exige documento, y el documento lo lee
recepción del carné que tiene delante.

Así que la reserva guarda plan, primer mes y matrícula —para que el mostrador sepa
qué cobrar— y recepción la cierra con **Inscribir y cobrar**: el alta de siempre,
precargada, con el documento como único campo nuevo y la fecha de hoy. La reserva
queda `attended` con su `membership_id`, y el cobro se hace en la ficha, donde
viven la mensualidad y la matrícula. No se cobra como clase: un primer mes
colgado de la reserva sería un pago que el ciclo de cobro no lee
(`class_bookings_enrollment_not_charged_here`).

Tres cosas del alta desde una reserva que no son obvias:

- **El documento tiene que ser de quien reservó**, si reservó con identidad.
  Teclear el carné de otra persona ataría la inscripción —y el QR y la billetera— a
  una ficha ajena. Se rechaza con 409 antes de crear nada.
- **La cuenta de Google con la que se reservó pasa a abrir la ficha**, si la ficha
  no tiene cuenta y la cuenta no abre otra. Sin esto la persona salía inscrita y
  la app seguía en el directorio hasta dictar un código que nadie le había
  pedido. Es la misma confianza que ese código —Firebase verificó la cuenta y
  recepción tiene delante a la persona— y la ficha solo llega ahí si su celular o
  su correo coincidían con los de la reserva.
- **Quien se dio de baja y vuelve** se reinscribe en el mismo paso. La reserva lo
  deja pasar a propósito, y mandar al mostrador a otra pantalla con la persona
  delante es la escalera que esto ahorra.

### La clase suelta se cobra sin inventar una ficha

Como la plaza de un evento (§ eventos): el cargo va al mismo ledger como `drop_in`
con `membership_id` nulo, y `charges_membership_unless_event` pasó a ser
`charges_membership_unless_walk_in`. Cobrar marca «vino»: nadie paga una clase a la
que no entra. La prueba con precio se cobra igual, y era un hueco propio: la lista
decía «cobrar S/ 40» y no había dónde. La llave de idempotencia sale de la
reserva, como la de los pagos, porque la comprobación de «ya pagada» no ve la
petición que todavía está en vuelo.

### Lo que nadie atendió sigue por venir una semana

«Por venir» traía solo de hoy en adelante, así que la reserva del martes de quien
llega el jueves estaba enterrada en el historial justo cuando hay que atenderla.
Una reserva sin atender sigue ahora en «por venir» siete días (`PENDING_DAYS`) y
sale del historial mientras tanto: las dos listas siguen sin pisarse. El campo
`upcomingTrials` de los horarios cuenta ya las tres, y conserva el nombre por la
app instalada.

### Lo que no hace

- **No reserva en gimnasios sin horario publicado.** Todo se pide sobre una clase
  con fecha, así que el gimnasio de horario libre sigue sin nada que reservar
  desde su ficha. Resolverlo pide una reserva de «día» sin clase, que la tabla hoy
  no admite (`class_name` y la hora son obligatorios).
- **No congela el precio del plan al inscribir.** La reserva enseña lo que el
  gimnasio publicaba; al hacer la ficha manda la tarifa vigente. Congelarlo en una
  reserva que puede no convertirse nunca es prometerle un precio a quien no se
  comprometió a nada.
- **No cobra por adelantado en la app.** Se paga en recepción, como todo en la
  versión 1.

---

## 14. El gimnasio agrega, la persona acepta

Lo pidió Mathyu en dos frases: el código de recepción ya no tenía sentido, y un
gimnasio que agrega a alguien tiene que preguntarle. El código de 6 dígitos
(`autenticacion.md`) resolvía un problema real —la ficha existe antes que la
cuenta y Firebase no dice a cuál corresponde— con un trámite que alguien tenía
que dictar y otro confirmar, y que era una pared para quien todavía no entrena
en ningún sitio. Al retirarlo apareció el agujero que tapaba sin querer:
inscribir por DNI a alguien que YA tenía cuenta metía el gimnasio en su
billetera sin preguntarle, y cualquier local que conociera un DNI podía hacerlo.

### La regla

**Ningún gimnasio aparece en la app de alguien sin que esa persona lo acepte.**
La ficha es del gimnasio y no espera a nadie —recepción inscribe, cobra y marca
la puerta igual, tenga la persona la app o no—; lo que espera es la billetera.

Cada alta deja una solicitud (`link_requests`, migración 0023). La billetera
enseña una ficha si nunca mandó solicitud o si alguna se aceptó
(`notAwaitingPerson`). Las anteriores a la 0023 siguen donde estaban, y no dejan
solicitud las altas que nacen de algo que pidió la propia persona —su reserva de
inscripción, su enlace de invitación— ni la del staff que se inscribe en su
propio local.

### A quién le llega

De la forma más cierta a la más débil:

1. **El QR de su cuenta**, escaneado en el mostrador. Va a esa cuenta y a
   ninguna otra. El QR (`SINCHI1:a:<token>`) lo emite la api, vence a los diez
   minutos, y canjearlo entrega nombre, celular y correo para no teclearlos; el
   DNI se sigue leyendo del carné.
2. **La cuenta que su identidad ya tenía**, porque entrena en otro gimnasio.
3. **El celular o el correo de la ficha**, para quien no estaba delante. La
   solicitud no los copia: los lee de `users`, y la ve la cuenta que entró con
   ese celular —el que dio al registrarse— o ese correo.

El tercero es débil y hay que decirlo: **el celular del registro no se
verifica**. Alguien que escriba el de otra persona podría aceptar una solicitud
que no es suya. Se eligió igual, sabiéndolo, porque sin él no se puede agregar a
nadie a distancia. Lo acotan tres cosas: aceptar deja qué cuenta contestó
(`decided_by_firebase_uid`), el gimnasio ve en la ficha si la persona la tiene
en su app, y el dueño puede desvincular. Verificar el celular por SMS cerraría
el hueco, y cuesta un proveedor.

### Lo que no es obvio

- **`account_claims` pasó a ser la fila estable de la cuenta.** El código tenía
  índice único y por eso los vencidos se borraban cada vez que alguien entraba;
  con ellos se iban el nombre y el celular de quien se registró hace más de diez
  minutos, que ahora hacen falta para encontrar sus solicitudes. La 0023 quita el
  índice, la fila se queda y el QR se renueva en ella. El código de 6 dígitos se
  sigue emitiendo solo porque la columna es NOT NULL y las apps viejas lo leen.
- **Aceptar sin ficha es entrar.** La api devuelve la sesión en la misma
  respuesta, y antes de marcar nada comprueba que ni la cuenta abra ya otra
  ficha ni la ficha abra con otra cuenta.
- **El mismo 404 para «no existe», «no es tuya» y «ya se contestó».**
  Distinguirlos le diría a quien prueba ids si acertó con la solicitud de otra
  persona.
- **Rechazar no borra la ficha.** Queda en el padrón del gimnasio, que lo ve y
  puede volver a mandarla. Se reenvía a la cuenta a la que iba: si llegó por un
  QR, reenviarla por celular abriría el camino débil sin motivo.
- **Una pendiente por ficha** (índice parcial): inscribir dos veces no le manda
  dos avisos a nadie.

### La app, de paso

Quien no tiene gimnasio ve la MISMA app que el alumno: su billetera —vacía, con
«Explorar gimnasios»—, Mi QR, Plan, Mensajes e Historial. Hubo antes unas
pestañas propias para esa cuenta, y Mathyu vio lo que tenían de malo al mirarlas
junto a la billetera: la misma persona veía otra app según tuviera o no una
ficha. Lo único que cambia es lo que enseña Mi QR mientras no hay membresía:

- **Sin ficha**, el QR de la cuenta (`SINCHI1:a:<token>`).
- **Con ficha y sin membresías**, su QR de alumno de siempre. Y ese QR sirve
  también en el mostrador de cualquier gimnasio donde la persona no esté —aunque
  entrene en otro—: `/staff/accounts/lookup-member` verifica la firma y lo canjea
  por su nombre, su celular y su documento, y el alta sale con ellos. La billetera
  ya lo prometía: «tu QR funciona en cualquier local de la red».

Las solicitudes llegan arriba de la billetera y de Mi QR, que las pide cada pocos
segundos porque es la pantalla que se tiene en la mano mientras recepción termina
el alta. En la ficha del staff, «En su app» dice si la persona la aceptó, y deja
reenviarla o retirarla.

### Lo que no hace

- **No avisa por push.** No hay canal: la solicitud se ve al abrir la app.
- **No convierte en solicitud la invitación por correo verificado.** Quien entra
  con un correo que un gimnasio invitó sigue quedando inscrito solo
  (`claimByVerifiedEmail`). El gimnasio tuvo que conocer su correo y su DNI, y
  cerrarlo es el siguiente paso de esta misma regla.

---

## 15. La persona corrige su nombre y su celular

Lo pidió Mathyu: tocar el avatar de arriba a la derecha tenía que llevar a editar
los datos de la cuenta, y en cualquier cuenta —la que no tiene gimnasio, la del
alumno y la de quien trabaja en uno—. No había ningún camino. El nombre y el
celular los escribía el mostrador, o la persona una sola vez al registrarse, y un
error de tipeo se quedaba para siempre.

- **Qué se edita:** el nombre y el celular. El documento no: lo lee el gimnasio
  del carné y es lo que ancla quién es quién. El correo tampoco, por ahora: es el
  de entrar, y cambiarlo exige verificar el nuevo.
- **Lo ven los gimnasios.** La identidad es una sola para toda la red (MD 5), y
  un padrón que conservara el nombre viejo seguiría llamando mal a la persona. El
  nombre de staff (`staff.display_name`) se corrige también, local por local,
  porque su política deja leer la fila propia sin gimnasio pero no escribirla.
- **El celular sigue siendo único.** Se compara normalizado —con y sin espacios es
  el mismo número— y quedarse con el de otra persona responde 409.
- **Una regla, dos puntas:** `checkAccountDetails` apaga el botón en la app y
  valida en la api, con la misma frase.
- **Sin ficha no hay ruta nueva:** `/auth/google` ya guarda lo que la persona dice
  de sí misma cuando se lo manda, así que corregir es volver a entrar con los
  datos nuevos.

Mi cuenta es la pantalla que se llamaba Ajustes: los datos arriba, y debajo lo que
ya tenía. La cuenta sin ficha entra también, y encuentra ahí cerrar sesión; lo que
no encuentra todavía es la baja, que sigue pidiendo una sesión de `/me`.

---

## 16. El celular se escribe eligiendo el país

Lo pidió Mathyu: en el registro, y en cualquier sitio donde se escribe un celular,
primero el código del país con su bandera y después el número.

Resultó ser más que forma. El campo era texto libre que arrancaba con «+51», y la
api solo contaba caracteres (`min(6)`); el código del país solo lo exigía Mi
cuenta. Quien borraba el prefijo y escribía `987654321` quedaba guardado así, y
para todo lo que usa el celular de llave —la clase gratis por persona, el índice
único de `users.phone`, las solicitudes de vínculo que se buscan por celular— ese
número y `+51987654321` eran dos personas.

- **Se pide en dos partes y se guarda en una.** `PhoneField` enseña la bandera y
  el código aparte del número, y hacia la pantalla devuelve un solo valor E.164
  (`+51987654321`), o vacío. No hay migración: es lo que ya se guardaba. Un número
  guardado se abre separándolo por su prefijo.
- **Una regla, dos puntas:** `checkPhoneNumber`. La app apaga el botón con ella y
  la api la corre en cada esquema que recibe un celular (`phoneSchema`), que
  además lo entrega normalizado: el mostrador que teclea con espacios ya no deja
  una fila que el índice único no reconoce como repetida.
- **La única regla por país es la de Perú:** nueve dígitos, empezando por 9. Es
  donde están los gimnasios, y un dígito de menos es el tipeo real: parece bueno y
  no llama a nadie. Para el resto basta E.164. La longitud de cada numeración del
  mundo es lo que hace pesar a libphonenumber cientos de KB, y no se trajo.
- **Los códigos compartidos se separan por código de área.** +1 es Estados
  Unidos, Canadá y medio Caribe; sin eso, el celular de alguien de República
  Dominicana se abría con la bandera de Estados Unidos. Canadá no se distingue
  —tiene decenas de códigos—: si la persona lo eligió, se respeta.
- **`/auth/google` no rechaza un celular malo: lo descarta.** Viaja con el inicio
  de sesión como dato suelto, y un 400 ahí ya dejó una vez la app colgada en el
  splash. La persona entra, y la primera reserva se lo pide porque falta.
- **El 400 dice el motivo.** El pipe de Zod respondía siempre «Datos invalidos.»,
  y la app solo enseña `message`; ahora sube la frase de una regla propia
  (`custom`). Los mensajes por defecto de Zod siguen sin subir: están en inglés y
  hablan de tipos, no de la persona.

Lo que había en Neon al hacerlo: ningún celular sin código de país, y una cuenta
sin ficha con un número peruano de siete dígitos, creada ese mismo día. Se deja
como está: la app lo vuelve a pedir antes de reservar.

---

## 17. La app sigue al teléfono, y el daltónico se fue

Lo pidió Mathyu: tema claro y oscuro según el dispositivo, y poder
contradecirlo desde la app. Y borrar la paleta para daltonismo.

### Los dos temas

La app nació oscura y sigue siendo su cara —un dojo se entrena de noche, el
celular se saca en la puerta— pero el tema **no es del producto, es del
teléfono**. Quien lo tiene en claro todo el día abre Sinchi y le pega una
pantalla negra.

- **Dos paletas con las mismas llaves.** `Palette` es una interfaz, no el tipo
  inferido de la paleta oscura, y esa es la pieza que importa: agregar un token
  rompe la compilación hasta que el tema claro también tenga valor. Sin eso la
  paleta clara se queda atrás a la primera prisa, y el fallo no se ve hasta que
  alguien mira la app de día. La pantalla nunca elige paleta: elige el token.
- **Tres valores, no un booleano:** `system`, `light`, `dark`. «Claro» y «el
  teléfono está en claro» son dos hechos distintos —el primero quiere que la app
  cambie sola al caer la noche, el segundo no— y guardar solo el resultado
  perdería la diferencia. Es la misma razón por la que las reglas del dominio
  devuelven el motivo y no un booleano.
- **La preferencia es del teléfono, no de la cuenta.** Va al llavero, no a la
  api: quien entra desde otro aparato no se la lleva, y eso es lo correcto — el
  tema depende de la pantalla que se tiene en la mano.
- **La elevación se invierte.** En oscuro una tarjeta se levanta aclarándose; en
  claro se levanta hasta el blanco y lo que se hunde es lo que se oscurece. Por
  eso las dos paletas no son un espejo hex por hex.
- **El semáforo también tiene dos juegos.** El verde `#2FD16D` sobre una tarjeta
  blanca da 1.9:1 y deja de ser texto. El juego claro son los mismos cuatro
  matices llevados al otro extremo de la rampa, y una prueba comprueba que los
  cuatro pasan 4.5:1 — igual que comprueba que el suelo de texto de cada tema
  pasa AA sobre las nueve superficies de su tema.
- **Las pantallas teñidas no siguen al tema.** El resultado de la puerta y el QR
  del alumno se pintan del degradado del estado en los dos temas: ese color se
  lee a un metro y es lo que el recepcionista mira antes que ninguna letra.
  Invertirlo con el teléfono convertiría el mismo hecho en dos pantallas
  distintas. Su tinta sale de `TINTED_PAPER` y `gradientInk`, no de
  `colors.ink`; tomarla del tema es lo que la dejaba negra sobre negro.
- **Ocho hex escritos a mano se fueron con esto.** `#A9C9B4`, `#D9CFA8`,
  `#C4BB98`… eran el gris del tema tirado hacia el color de una tarjeta teñida,
  y solo valían para el oscuro. Ahora los calcula `mutedOn`, que parte del gris
  del tema que toque.
- **La web también, desde §20.** Aquí decía que `apps/web` se quedaba oscura
  «porque es una página de venta con una sola cara». Dejó de serlo cuando entró
  el panel del dueño, que no es una página de venta sino una herramienta que se
  abre a diario. El porqué del cambio y lo que quedó desalineado a propósito
  —el icono y la captura de Open Graph— están en §20.

Lo que hay que recordar al probar: `app.json` pasó de `userInterfaceStyle:
"dark"` a `"automatic"`, así que **hace falta `expo prebuild` para que iOS deje
de forzar el oscuro** — sin eso `useColorScheme()` devuelve siempre `dark` y el
«Automático» parece roto. La pantalla de arranque sigue oscura en los dos temas
a propósito: `splash-icon.png` trae su propio fondo horneado, y la portada del
layout raíz espera también a que el llavero conteste el tema para que el cambio
—si la preferencia guardada contradecía al teléfono— ocurra detrás de ella.

### Lo que se retiró: la paleta para daltonismo

Un interruptor en Ajustes cambiaba el verde/rojo del semáforo por azul/magenta.
El razonamiento era bueno y está escrito: en este producto el color ES la
información, y el 8% de los hombres tiene alguna deficiencia al rojo-verde.

Se retira porque **nunca fue lo que protegía a esa persona**. Lo que la protege
es la otra mitad de aquella decisión, que se queda: el motivo del rechazo
siempre va escrito, nunca «acceso denegado» a secas (MD 4.3), y el semáforo
siempre viene acompañado de su título —«Puedes entrar», «Acceso suspendido»—.
Con eso, quien no distingue verde de rojo opera la puerta leyendo, que es lo que
de verdad hacía. La paleta alternativa solo cambiaba la velocidad de lectura de
un dato que ya estaba escrito, y a cambio pedía mantener dos juegos de color
—ahora habrían sido cuatro, con el tema claro— y una pantalla de ajustes que
explicaba una decisión de accesibilidad a quien solo venía a cambiar el tema.

Si vuelve, vuelve con lo que le faltaba: una forma distinta por estado, no solo
un tono distinto. Un punto, un triángulo y una cruz se distinguen sin color y
sin leer, que es lo que la paleta prometía y no daba.


## 18. Los reportes del dueño: cuánto entró y quién viene

`summary` contesta «¿cómo va el mes?» con cinco cifras y lo abre el mostrador
cien veces al día. Lo que faltaba es la otra pregunta, la que se hace quien ya
decidió que el sistema le sirve: **de dónde sale mi plata y cómo está usando el
gimnasio mi gente**. Son tres rutas nuevas, todas del dueño.

El cálculo vive en `packages/shared` —`computeRevenue`, `computeAttendanceRanking`—
y la api solo trae las filas. Agregar en SQL dejaría la regla escrita donde no se
puede probar sin levantar Postgres, y el panel tendría que creérsela sin poder
recalcular nada.

### Ingreso es lo cobrado, y nada más

Un cargo `pending` es deuda: ya lo cuenta `computeReceivable`, al otro lado del
panel. Sumarlo aquí haría que el mismo sol apareciera dos veces —una como
cobrado y otra como por cobrar— y es exactamente así como un dueño deja de
confiar en la pantalla. El filtro va dentro de la función pura, no en el `where`,
para que una consulta que se olvide no pueda inventar ingresos.

### El día es el del gimnasio, no el de UTC

Lima es UTC−5: la mensualidad cobrada a las 8 de la noche del 31 se guarda como
la 1 de la madrugada del 1. Agrupando por UTC, la caja de la noche —que en un
dojo es cuando entrena casi todo el mundo, y por tanto cuando se cobra— se va al
día siguiente, y al mes siguiente si el día era 31. El dueño que cuenta el
efectivo al cerrar encuentra un número que no le cuadra, y tiene razón él.

### La serie trae los días vacíos

Lo barato es devolver solo los días con cobros. Entonces un gimnasio que cobró
lunes, miércoles y viernes sale como tres puntos seguidos: el gráfico dibuja una
semana constante y esconde que el martes y el jueves no entró un sol. **El hueco
ES el dato** — es lo que hace visible el mes en que la cosa se cayó. Un año por
día son 365 puntos; el coste está acotado.

### «Los que menos vienen» no se calcula contando

El panel enseña dos listas de gente. La primera —quién viene más— es contar. La
segunda **no**, y ordenar de menos a más asistencias mezcla tres casos que piden
acciones distintas:

1. el que se inscribió anteayer y todavía no ha venido. No está a la fuga, es
   nuevo, y llamarlo para preguntarle por qué no viene es ridículo;
2. el de 2 veces por semana que vino 8 veces en el mes. Usó su plan al **100%**, y
   aparecería debajo del de ilimitado que vino 12 y está flojeando. Contar sin
   mirar el plan compara cosas que no son comparables;
3. el que sí dejó de venir.

Así que la lista de riesgo ordena por **días sin aparecer**, que es lo que de
verdad predice una baja, con dos cotas:

| Cota | Por qué |
|---|---|
| `NEW_MEMBER_GRACE_DAYS = 14` | Quien se inscribió el lunes y entrena los sábados lleva seis días sin aparecer y está perfectamente. Una lista de riesgo llena de recién llegados se deja de mirar. |
| `FADING_AFTER_DAYS = 10` | Diez días cubren dos semanas de un plan de 2x: tres sesiones seguidas saltadas ya no es «ando ocupado». |

Y cada fila trae su **motivo**, no un booleano «en riesgo»: `never_came` es un
alta que falló —nadie le explicó cómo entrar, o lo inscribió alguien más— y
`absent` es algo que pasó después. Son dos llamadas distintas, y meterlos en el
mismo saco manda el mensaje equivocado a la mitad de la lista.

El umbral es **uno solo y no uno por plan**, a propósito. Calcularlo contra el
cupo —al de ilimitado se le avisaría a los 4 días y al de 2x a los 12— da una
lista más fina y una que el dueño no puede explicarse a sí mismo: dos alumnos con
la misma ausencia, uno dentro y el otro fuera. Un número que se entiende se usa.

**`lastVisit` mira todo el historial, no solo el rango.** Si mirara solo el rango,
quien vino el día antes de `from` saldría como «nunca vino», que es una acusación
falsa y además la que peor se recibe de un sistema.

El top sí es contar —«alumno del mes» significa quien más vino y todo el mundo lo
entiende así— pero cada fila lleva su uso del cupo al lado, que es lo que deja ver
que el segundo puesto con plan de 2x rindió más que el primero con ilimitado. En
un plan ilimitado ese dato es `null` y no `1`: no hay cupo contra el que medir, y
fingir uno pondría a todo el mundo al 100% o al 0% según se redondee.

### El rango se pide, no se adivina

Ninguna de las tres rutas tiene periodo por defecto. Una ruta de reportes que
decide sola «el mes en curso» es la que después devuelve un número del que el
cliente no sabe de qué periodo es. Quien pregunta dice de cuándo a cuándo; el
defecto vive en la pantalla, que sí tiene que llegar con algo puesto.

El tope de un año no es comercial: la serie por día de un rango mayor son más de
365 puntos, que ni se leen en un gráfico ni caben en el ancho de una pantalla. Y
`from` después de `through` se rechaza con 400 en vez de devolver cero, que
parecería un gimnasio parado y no una petición al revés.

### Lo que estrena el riesgo, y cómo se prueba

Hasta ahora ninguna ruta devolvía **dinero agregado**. Un `where` que se olvide
del tenant aquí no es una fila de más: es la facturación de un competidor. Por eso
`reports.e2e.test.ts` cobra en otro gimnasio y comprueba que el total del primero
no se mueve, contra Postgres con RLS y un rol sin `BYPASSRLS` — con él, esa prueba
pasaría sin probar nada.

Un fallo que encontró: `2026-02-30` respondía **500**. `plainDate` lanza con una
fecha que no existe y la excepción subía desde dentro del `refine` de Zod, así que
la api culpaba al servidor de un error del cliente.

## 19. El panel del dueño vive en la web, y por eso la landing dejó de ser estática

`apps/web` nació como una landing con `output: 'export'`, y su `next.config.ts`
lo decía en voz alta: «si algún día alguien añade un endpoint, el build falla en
vez de arrastrar un servidor sin querer». Ese aviso se ha cobrado ahora, a
propósito. Conviene dejar escrito a cambio de qué.

La especificación siempre puso el panel aquí (MD 9: «`/web` Next.js — panel del
gimnasio», y la fase 2 del orden de construcción). Lo que se construyó primero
fue la app, así que la web se quedó de landing. El panel entra cuando el dueño
pide sentarse a mirar sus números en una pantalla grande: el mostrador es la app
y siempre lo será, pero el corte de caja, el ranking de asistencia y el editor de
la biblioteca no se hacen de pie con un teléfono.

### La cookie decide la arquitectura entera

El JWT de Sinchi lleva `tenantId`, `staffId` y `role` firmados: abre el padrón,
la caja y la biblioteca del local. En la app vive en el llavero del teléfono. En
un navegador no hay equivalente —`localStorage` lo lee cualquier script que llegue
a la página— así que va en cookie **`httpOnly`**.

Y ahí está la consecuencia que da forma a todo lo demás: **una cookie `httpOnly`
de `sinchi.fit` tampoco se puede mandar a Cloud Run**, que está en otro dominio.
Quien habla con la api es el servidor de Next, leyendo la cookie. De eso salen
tres cosas, ninguna opcional:

- los Server Components pintan ya con los datos, así que en el navegador **no hay
  cliente de api, ni token, ni URL de la api**;
- las escrituras van por **Server Actions**, no por rutas propias: una Route
  Handler inventaría un segundo contrato HTTP —el del panel con su propio
  servidor— que habría que documentar, versionar y validar aparte;
- **no hace falta abrir CORS a nadie.** El `enableCors` de la api sigue apuntando
  a `/\.sinchi\.pe$/`, que además es el dominio equivocado (hoy es `sinchi.fit`);
  se deja como está porque ningún navegador llama a la api, y arreglarlo «por si
  acaso» abriría una puerta que nadie usa.

`src/panel/api.ts` importa `server-only`: si alguien lo mete en un componente de
cliente, el build falla en vez de publicar el token.

### Lo que NO se pierde

La landing **sigue siendo estática**. Sus páginas no leen cookies ni cabeceras,
así que el App Router las prerenderiza en el build y Vercel las sirve desde el
CDN igual que antes. Se comprueba en la salida de `next build`: `/`,
`/privacidad` y `/eliminar-cuenta` salen con `○` (estáticas) y solo `/panel/*`
con `ƒ`. Lo que cambió es que ahora, además, hay rutas que corren en el servidor.

### Dos puertas, un solo tramo común

Se entra con Google o con correo, como en la app, y por la misma razón: el dueño
dio de alta su gimnasio con Google —es lo que su vínculo automático por
`email_verified` necesita (`autenticacion.md`)— así que es la puerta que va a
usar. El botón lo dibuja Google Identity Services y **solo aparece si hay cliente
OAuth configurado**, igual que `googleAuthReady()` en la app: enseñar un botón
que lleva a `OPERATION_NOT_ALLOWED` es la forma más cara de decir «falta
configurar».

La credencial la obtiene el navegador —no hay forma de que la obtenga el
servidor: el botón y el consentimiento son de Google— pero el canje por el ID
token de Firebase (`signInWithIdp`) y por la sesión de Sinchi pasa en el
servidor. Al navegador no vuelve ningún token.

Las dos puertas comparten `abrirSesion`, y eso importa: lo que decide ahí —que la
cuenta tenga ficha, que sea dueño, cuánto dura la cookie— tiene que valer igual
por las dos. Dos copias de esa comprobación es como una de ellas acaba dejando
entrar a recepción.

### El panel es del dueño, y recepción no entra

`requireOwner` rebota a recepción al login con un motivo escrito. No es celo: el
menú entero —ganancias, materiales, el ranking— son rutas que la api le responde
con 403, y este producto ya conoce ese defecto: una acción que invita a algo que
la api va a rechazar. Su sitio es la app, de pie en el mostrador.

### El nombre del local viaja con la sesión

No hay ruta que devuelva solo el tenant: habría que traerse el padrón entero para
pintar una línea de la barra lateral. Se resuelve una vez al entrar, desde
`/auth/modes` —que ya trae los puestos con el nombre puesto, justo para que nadie
tenga que elegir entre dos uuid— y se guarda con la sesión. Si el dueño le cambia
el nombre a su local, la barra se entera cuando vuelva a entrar.

### Una trampa del typecheck

`typedRoutes: true` genera el manifiesto de rutas **durante el build**, así que en
un clon limpio `tsc --noEmit` fallaba en TODOS los `<Link>`, incluidos los de
rutas que sí existen — un error que parece del código recién escrito y no lo es.
Se arregla con `next typegen` en el `pretypecheck`. Es el mismo defecto que el
`.expo/types/router.d.ts` de la app, y falla igual de mal: el CI no lo ve.


## 20. La web sigue al sistema, y el semáforo claro se tuvo que oscurecer

§17 dejó la web fuera del tema claro con un argumento que era cierto entonces:
«es una página de venta con una sola cara». El panel del dueño la cambió — eso
no es una página de venta, es una herramienta que alguien abre todos los lunes a
mirar su plata, y ahí vale el mismo argumento que en la app: **el tema no es del
producto, es del aparato de quien mira**.

Así que las dos caras, y con el mismo modelo de la app: se sigue al sistema por
defecto y hay un interruptor de tres estados para contradecirlo. Tres y no un
booleano por la misma razón de §17 — «claro» y «el sistema está en claro» son
dos hechos distintos, y guardar solo el resultado perdería la diferencia.

### El orden de las tres reglas CSS

1. `:root` lleva el **oscuro**. Es la cara de la marca y es lo que ve quien no
   expresa preferencia — incluido un navegador que no entienda
   `prefers-color-scheme`, que así cae en una página entera y no en una a medio
   pintar;
2. el claro entra solo si el sistema lo pide **y** la persona no ha dicho lo
   contrario (`:not([data-theme="dark"])`);
3. el atributo explícito gana siempre: es el interruptor.

Quitar el atributo —y no ponerlo en `system`— es lo que devuelve el mando al
`@media`. Con un tercer valor ahí, ninguna regla casaría.

`color-scheme` va en las tres. Sin él, el navegador pinta los controles nativos
y la barra de scroll del tema del sistema aunque la página esté en el otro: una
barra blanca al lado de una página negra.

### El guion bloqueante, que se paga con gusto

La preferencia vive en `localStorage` —es de este navegador, no de la cuenta— y
la aplica un script inline en `<head>`, **antes de que se pinte nada**.
Aplicarla desde React haría que quien eligió claro viera un fogonazo negro en
cada carga. Es el único caso donde un script bloqueante vale la pena, y por eso
son dos líneas envueltas en `try`: en una ventana privada `localStorage` puede
lanzar al leerlo, y una excepción ahí deja la página en blanco.

### Lo que queda desalineado a propósito

El icono y la captura de Open Graph **se hornean oscuros en el build**, que era
la otra mitad del argumento de §17 y esa sigue en pie: se generan sin visitante
al que consultarle el tema. Así que la vista previa en WhatsApp sale oscura
aunque quien abra el enlace tenga el sistema en claro. Se acepta: es una imagen
de marca, no una pantalla de la aplicación.

### EL SEMÁFORO CLARO SE TUVO QUE OSCURECER, y lo encontró una prueba

`SEMAPHORE_ON_LIGHT` decía pasar 4.5:1 «sobre la superficie más clara del tema»,
y era exacto para lo que había: la app **nunca** pone el semáforo sobre el fondo
de página, siempre sobre una tarjeta. La web sí — su color de enlace es `--ok`
sobre el fondo— y ahí el verde daba **4.23:1**.

La corrección obvia fue apuntar a `canvas`, que era la superficie que se tenía
delante. La prueba ampliada la cazó a los dos minutos: `screenScanner` es más
oscura todavía, y la peor de las nueve es `surfaceHigher`. Los cuatro se
recalcularon contra ESA, que es lo que impide que el siguiente retoque repita el
error.

Bajaron entre un 7 y un 13%: imperceptible como tono —el ok sigue siendo verde y
el bad rojo, que es lo que el recepcionista ya aprendió a leer— y la tinta clara
que va encima gana contraste en vez de perderlo.

La prueba de `@sinchi/ui` pasó de medir contra una superficie a medir contra las
nueve, con la lista extraída fuera para que la compartan las dos que la miran
—el suelo de texto y el semáforo—: con una copia en cada una, ampliar la lista
arregla solo la que uno se acuerde de tocar.

### De paso, dos tokens que el panel usaba sin existir

`--chip-active` y `--text-bright` se referenciaban desde el panel y `tokens.ts`
no los emitía, así que resolvían a nada. No se veía porque los dos caían en
sitios donde el valor heredado pasaba por bueno.

---

## 21. El panel de Sinchi: administrar la red sin abrir la consola de Neon

Hasta aquí, todo el poder del sistema era de gimnasio hacia adentro. Lo que cruza
gimnasios —cobrar la suscripción, repartir códigos de promoción, borrar una
siembra de pruebas que se coló en el directorio— vivía en la línea de comandos
(`saas-cli`, `db:purge`), y ahí estuvo bien mientras el único que lo hacía estaba
sentado frente al repo con la cadena de Neon a mano.

Tres cosas lo cambiaron a la vez:

- hay que poder **suspender** a un local que abusa sin abrir un terminal;
- hay que dejar **rastro** de quién lo hizo y por qué — un `UPDATE` a mano no lo
  deja, y «¿quién sacó a este gimnasio?» es una pregunta que se hace tarde;
- hay que poder darle acceso **a una segunda persona** sin darle la base de datos.

### Por qué no es un rol más del `AppRole`

La forma barata era `AppRole = 'student' | 'front_desk' | 'owner' |
'platform_admin'` y un `@Roles('platform_admin')` donde hiciera falta. Se
descartó por una asimetría que solo se ve escribiéndola: `Roles(...)` protege
*hacia adentro* —dice quién puede entrar a esta ruta— pero no protege *hacia
afuera*. Con un cuarto rol, cada ruta que hoy dice `StaffOnly()` tendría que
acordarse de excluirlo, y **la que se olvide no falla: deja entrar**.

Son dos tokens de formas distintas, separados por un discriminante (`scope:
'platform'`), y `AuthGuard` los reparte en el mismo sitio donde verifica la
firma. El resultado es simétrico y no hay nada que recordar por ruta: un token
del panel de Sinchi no abre ninguna ruta de gimnasio, y uno de gimnasio no abre
ninguna del panel. Las dos mitades tienen su prueba en `admin.e2e.test.ts`.

`AppRole` además significa otra cosa: «con qué se abre la APP». Quien administra
Sinchi no abre ninguna app. Meterlo ahí habría sido mentirle al nombre.

### El aislamiento por tenant no se tocó

La tentación evidente era una excepción en las políticas RLS —un
`app.platform_admin` que las abriera todas— y así el panel leería la red entera
con una consulta. Sería una llave maestra en el mecanismo que sostiene que los
datos de un dojo no se vean desde otro, a cambio de ahorrarse unas consultas en
una pantalla que mira **una persona**.

Así que el panel entra por donde entra el mostrador: `withTenant`, una
transacción por gimnasio. Listar N gimnasios son N transacciones, y eso está
escrito en el archivo que lo hace. Con los gimnasios que hay, es menos que el
arranque en frío de Cloud Run. El día que pese, la salida es una vista
materializada que refresque el trabajo diario — no la llave maestra.

Lo global (`tenants`, `saas_*`, `users`, `platform_*`) no lleva RLS y se lee de
una vez, como ya se leía.

### Suspender es una expulsión, y no se parece al corte por impago

Son dos cosas distintas y el glosario las separa a propósito:

| | corte por impago (`read_only`) | suspensión (`tenants.status`) |
|---|---|---|
| quién lo decide | el reloj | una persona, con motivo escrito |
| la puerta | **sigue abierta**: el alumno marca | el local sale de Sinchi |
| qué pierde | dar de alta, cobrar, el directorio | la entrada de su staff |
| se deshace | pagando | reactivando |

La promesa de que «la puerta nunca se cierra» (§8) es sobre el impago, y sigue
intacta. Una suspensión es otra cosa: el local abusó, y su staff deja de poder
entrar con el motivo en pantalla. Lo que **no** se toca son los datos del alumno
—su billetera, su historial, sus pagos siguen donde estaban—: no entrena en un
gimnasio que sacamos, pero la culpa de eso no es suya.

Y quien tiene otra puerta entra por ella: si además entrena en otro lado, o lleva
un segundo local, la suspensión de uno no lo expulsa de Sinchi.

### Borrar pide dos actos deliberados

`db:purge` ya tenía las dos reglas buenas y estaban en un script: **enseña antes
de borrar** y **el identificador se escribe, sin comodines**. Subieron al dominio
(`checkGymDeletion`, en `@sinchi/shared`) y se les sumó una tercera: **antes hay
que suspenderlo**. Así el borrado nunca es el primer contacto —hay un motivo
escrito, un dueño avisado y tiempo en medio para que alguien diga que no— y un
clic en la fila equivocada no se lleva un negocio.

Al estar en `shared`, la pantalla apaga el botón por el motivo exacto por el que
la api respondería 403, que es la regla del repo para todo lo demás.

La cascada de Postgres atraviesa las políticas RLS y se lleva lo de dentro con el
rol de la api, que no tiene BYPASSRLS. Eso **no se dedujo de la documentación**:
lo afirma una prueba de punta a punta contra Postgres de verdad, porque si no
fuera cierto el borrado fallaría a medias.

### El registro sobrevive a lo que nombra

`platform_actions.tenant_id` va **sin clave foránea**, y es deliberado: la acción
que más importa registrar es justo la que borra el gimnasio. Con `cascade` se
borraría con él; con `restrict` impediría borrarlo. Queda el uuid suelto y, al
lado, `subject` con el slug legible — que es lo que se lee cuando ese gimnasio ya
no existe.

Por lo mismo, a un administrador se le **retira** el acceso en vez de borrarlo:
su fila es a quien apunta el registro.

### El primero nace en la migración

Arrancar el panel tiene el problema del huevo y la gallina: solo un administrador
puede invitar a otro. El primero se inserta en `0024`, escrito y versionado. Las
alternativas eran una variable de entorno —invisible en el repo, distinta en cada
despliegue— o un endpoint de arranque que quedaría abierto para siempre.

El correo no es un secreto: es el del autor de cada commit de este repo. Lo que
da acceso no es conocerlo, sino **presentarlo verificado por Google**. Y solo por
Google: es más estricto que el vínculo automático del dueño, y la diferencia es
lo que hay detrás — allí se abre el panel de un local, aquí el que puede
eliminarlos todos.

### Retirar un acceso corta la sesión abierta

El token del panel dura doce horas, no una semana: su dueño está frente a un
navegador con Google a un clic, no en la puerta de un gimnasio sin datos. Pero la
vida corta no basta, así que **cada petición relee la fila**
(`PlatformAdminGuard`). Sin eso, quitarle el acceso a alguien no surtiría efecto
hasta medio día después — medio día de poder sobre la red entera.

Cuesta una consulta por petición y es el mismo razonamiento por el que
`switch-to-staff` relee `staff` en vez de creerle al rol firmado.

Dos negativas más, las dos en `shared` y las dos contra el mismo fallo: **nadie
se retira a sí mismo** y **nadie retira al último**. De un panel con cero
administradores no se sale desde dentro; se sale escribiendo SQL contra Neon.

## 22. El logo del gimnasio: opcional, en la base y achicado en el teléfono

Hasta aquí un dojo era su nombre en letras: en la billetera del alumno, en el
directorio, en la puerta. El dueño que ya tiene una marca —el escudo del club, el
letrero del local— no tenía dónde ponerla. Ahora la pone al darse de alta, o
después desde el padrón («Logo y redes»).

**Es opcional de punta a punta.** El profesor que arranca con doce alumnos no
tiene logo y no tiene por qué inventarse uno. Sin logo se ven sus iniciales en la
misma baldosa, como un alumno sin foto: una lista donde unos tienen baldosa y
otros un hueco se lee como una lista rota.

### En la base, no en el bucket de los videos

Lo natural parecía reusar la subida firmada de los videos (migración 0015). Se
descartó porque no comparten nada de lo que aquella resolvió:

- **el bucket en producción no existe.** `VIDEO_BUCKET` es opcional y hoy no
  está puesto: colgar el logo de él era soltar una función que en producción
  responde «no configurado»;
- **un video de alumnos es privado y se sirve firmado; un logo es público**, sale
  en el directorio a quien no tiene cuenta. Una URL firmada que caduca en dos
  horas es justo lo contrario de lo que quiere una imagen que el teléfono debería
  guardar en caché para siempre;
- **pesa poco.** A 512 píxeles por lado son decenas de KB: mil gimnasios con logo
  son decenas de megas en Postgres.

Va en su propia tabla (`gym_logos`) con un puntero en `tenants.logo_id`, y no
como una columna `bytea` en `tenants`: esa fila se lee entera en muchos sitios, y
cada lectura arrastraría la imagen. El puntero sí va en `tenants` porque ahí se
lee todo lo demás del gimnasio: la billetera, el padrón y el directorio ya traen
esa fila, y el logo viaja con ella sin una consulta más.

### Achicado en el teléfono, comprobado en la api

Una foto del letrero sale del celular con 12 megapíxeles y cuatro megas. Hay dos
sitios donde achicarla, y se eligió el teléfono (`expo-image-manipulator`):

- en la api habría que subir los cuatro megas por datos móviles para tirar el
  99 %;
- y habría que meter `sharp` —nativo— en una imagen alpine construida con
  `npm ci --ignore-scripts`, con un lockfile generado en macOS. Si su binario no
  cargara, no fallaría la subida del logo: fallaría el arranque de la api.

El teléfono no es de fiar, así que la api **no se cree nada de lo que declara**:
lee el tipo y las dimensiones de los bytes (`readImageHeader`, solo la cabecera,
sin decodificar) y los juzga con la misma regla que usó el teléfono,
`checkGymLogo`. Solo PNG y JPEG.

### El tope que importa es el de píxeles

Un PNG de un solo color comprime a casi nada: 20.000 × 20.000 píxeles caben en
menos de un mega y, al abrirlos, son 1,6 GB de memoria. Con un tope solo de
bytes, un archivo así en el directorio cerraría la app de todo el que lo mire.
Por eso `GYM_LOGO_MAX_SIDE` (512) está en el dominio, en la api y en un `CHECK`
de la base, y por eso la api mide sin decodificar: abrir la imagen para medirla
sería caer justo en lo que el tope evita.

### Una dirección que nunca cambia de contenido

El logo se sirve en `GET /v1/gyms/logos/:logoId` con un año de caché e
`immutable`. Funciona porque cambiar el logo **no actualiza la fila: la borra y
crea otra con otro id**. La dirección vieja deja de responder y la nueva es otra
dirección, así que ningún teléfono se queda con el logo anterior en caché.

La api manda el `logoId` y no la dirección entera: cada cliente la arma con
`gymLogoPath` contra la api con la que ya habla. Si la mandara entera tendría que
usar `PUBLIC_BASE_URL`, que en local apunta al servicio desplegado — y ese no
tiene los logos de la base de pruebas.

### Blanco en los dos temas

La baldosa del logo es blanca también en el tema oscuro. Casi todo logo se diseñó
sobre papel blanco y muchos llegan con el fondo transparente: sobre la superficie
oscura, un escudo negro desaparece. El caso contrario —un logo blanco sobre
transparente— se pierde en el blanco, y por eso la pantalla «Logo y redes» lo avisa
antes de subirlo en vez de intentar adivinarlo.

## 23. La web y las redes del gimnasio: la dirección la arma Sinchi

Junto al logo, el dueño puede poner su página web, su Instagram, su Facebook y su
TikTok. Todo opcional: muchos dojos no tienen web, pero casi todos tienen alguna
red, y ahí es donde se ve cómo entrenan. Van en el alta (plegadas, para no
alargar el paso 2 a quien no tiene ninguna) y en «Logo y redes»; se ven en la
ficha del directorio, cada una abriendo la suya.

**WhatsApp no está, a propósito.** Con el alumno se habla por el chat de Sinchi
(§12), y un botón de WhatsApp en la ficha se llevaría la conversación fuera.

### Se guarda la dirección canónica, no lo que pegó el dueño

La forma barata era un campo de texto por red. Se descartó por lo que muestra la
ficha: la etiqueta «Instagram» al lado de un enlace promete que abre Instagram, y
un campo libre con esa etiqueta es un sitio donde cabe cualquier dirección
disfrazada. Así que `normalizeGymLink` entiende las formas en que la gente lo
escribe —`@midojo`, `midojo`, el enlace del perfil con el rastreo que Instagram
pega detrás— y **arma** la dirección del perfil; lo que no sabe convertir en un
perfil lo rechaza con su motivo. Un `CHECK` por columna repite la forma en la
base.

Casos que salieron escribiéndolo, cada uno con su prueba en
`gym-links.test.ts`:

- el enlace de una **publicación** no es el perfil: se dice así, en vez de
  guardarlo y que la ficha abra un reel;
- el **enlace corto** de TikTok (`vm.tiktok.com/…`, lo que da «Compartir
  perfil») redirige, pero la dirección no dice a quién, y no se puede comprobar
  sin seguirla: se pide el usuario;
- Facebook es la única red donde la página **no siempre tiene usuario**:
  `profile.php?id=…`, `/p/Nombre-123` y `/share/…` se aceptan con su ruta, porque
  son la única dirección que esa página tiene;
- una red pegada en el campo de la web se manda a su campo: si no, la ficha diría
  lo mismo dos veces;
- `https://midojo.pe@otro.com` abre `otro.com`. Ni la regla ni el `CHECK` dejan
  nada entre el host y la ruta.

### Guardar sin tocar no cambia nada

«Logo y redes» vuelve a mostrar lo guardado como lo escribiría el dueño
(`editableGymLink`): `@midojo`, `facebook.com/pagina`. A la web solo se le quita
el `https://`, no el `www.` ni un `http://`: al volver a guardar sin tocarla,
cualquiera de los dos cambiaría la dirección, y hay sitios que solo responden con
`www.` o sin certificado. Una prueba recorre direcciones guardadas y comprueba que
editar y guardar devuelve exactamente la misma.

### Cuatro columnas y no una tabla de enlaces

Son cuatro y fijas, y cada una lleva su propia regla. Con una tabla genérica
(red, dirección), la garantía de que la fila de Instagram abre Instagram sería un
`CASE` dentro de un `CHECK`, y añadir una red dejaría de ser una migración que se
lee de un vistazo.

## 24. Clases y precios: una puerta para todo lo que el gimnasio ofrece

El dueño tenía lo que ofrece repartido en tres pantallas con dos entradas
separadas en el padrón: «Horarios» arriba, «Planes y precios» abajo del todo —con
cuatro filas en medio— y la matrícula, la clase suelta y la clase de prueba
dentro de la segunda. Responden a la misma pregunta, «¿qué ofrezco?», y
separadas fallaban en el peor momento: al darse de alta, la app lo llevaba a
Planes y nada lo llevaba después al horario. Sin horario, su gimnasio sale en el
directorio como «0 clases por semana» y nadie puede reservar.

Ahora es **una fila, «Clases y precios», con tres pestañas**: Planes, Horarios y
Otros cobros. Al crear el gimnasio se abre en modo guía (`?setup=1`): «Paso 1 de
2 · Tus planes», y con el primer plan escrito, «Siguiente: tu horario». El
horario se puede dejar para después y el botón lo dice («Lo hago después»): no
tenerlo no impide inscribir a nadie, y retener al dueño ahí es peor que dejarlo
salir sabiendo lo que le falta.

**Pestañas y no una pantalla larga.** Se leen distinto —los planes por precio, el
horario por día— y en una sola lista cada una le estorbaría a la otra. Las tres
quedan montadas aunque no se vean: cambiar de pestaña no puede borrar la
matrícula a medio escribir. Los editores de cada plan y de cada clase siguen
siendo sus propias pantallas.

Consecuencia pequeña: «Otros cobros» ya no cierra al guardar, porque cerrar se
llevaría también las otras dos pestañas. Se queda y dice «Guardado».

### Los días de gracia, también ahí

`tenants.grace_days` existía desde la `0000` y solo lo cambiaba el panel de
Sinchi, hasta que un gimnasio pidió «poner para configurar día de gracia». Va en
«Otros cobros» porque es la misma decisión que la matrícula vista desde el otro
lado: cuánto le aguanta el local a quien no pagó. Solo el dueño la cambia.

Lo que no es obvio es que **el cambio se aplica en el acto**: la gracia se lee
al evaluar cada ficha, no la aplica el cron de las 06:00. Bajarla de 10 a 3 deja
fuera, en ese mismo instante, a quien lleva cinco días de atraso y ayer entraba.
Por eso el campo dice, antes de guardar, cuántos alumnos quedan fuera o vuelven
a entrar (`graceChangeImpact`), y al guardar la app vuelve a pedir el padrón:
el semáforo que tenía en memoria lo calculó el servidor con la gracia anterior.

En la api el campo es **opcional**: la app instalada va por detrás, y la que no
lo conoce guarda los precios sin él. Si faltar significara «volver a 5», cada
dueño con una app vieja que tocara la matrícula le devolvería la gracia al valor
por defecto sin saberlo.

### Para qué edades es la clase

Lo pidió un dojo: «hay judo kids de 3 a 7 años y después, en otro horario, judo
kids de 8 a 13». Hasta la `0028` eran dos bloques con el mismo nombre que solo
se distinguían por la hora, o por una edad escrita a mano dentro del nombre.

Son **dos columnas opcionales** (`min_age`, `max_age`) y no un texto, porque el
rango se lee en cuatro sitios —la lista del dueño, el editor, la ficha del
directorio y el horario del alumno— y `formatAgeRange` lo escribe igual en
todos: «3 a 7 años», «desde 16 años», «hasta 5 años». Con texto libre cada
gimnasio lo escribiría a su manera, y el padre que compara dos dojos no sabría
si «3-7» y «de 3 a 7» son lo mismo. Cada extremo va por su lado porque «adultos,
desde 16» no tiene máximo.

**No restringe nada.** Quien reserva la clase de un niño es casi siempre su
padre, con su propia cuenta, y la puerta no sabe la edad de nadie. Pedir la
fecha de nacimiento para poder hacer cumplir el rango sería un dato personal más
—de un menor, además— a cambio de una regla que el sensei aplica mejor mirando.
Es información para elegir bien.

Igual que la gracia, en la api las edades son **opcionales y van en pareja**: la
app que no las conoce edita la hora de «Judo kids» sin borrarle el «3 a 7 años».

---

## 25. Las personas desde el panel: corregir, banear y cumplir las bajas

Lo pidió Mathyu: ver la lista de usuarios, corregir sus datos, banearlos y
eliminar sus cuentas. Las tres cosas chocaron con algo que ya existía, y cada
choque dio una decisión.

### Una persona tiene dos formas, y las dos se atienden

**Con ficha** es una fila en `users`: está en el padrón de algún gimnasio, tenga
o no la app. **Sin ficha** es una cuenta de Google que entró a la app y no está
en ningún padrón (`account_claims`) — el curioso del directorio. La segunda no se
podía dejar fuera: es justo la que reserva clases que nunca viene a tomar y le
escribe a los gimnasios, que son los dos abusos que motivan un baneo. Por eso
hay dos pestañas y no una tabla: mezclarlas invitaría a buscar un documento que
la mitad de las filas no tiene.

### Corregir reusa el camino de la propia persona

Nombre y celular pasan por `IdentityService.updateDetails` —el mismo que usa la
app cuando la persona se corrige sola (§15)— y por `checkAccountDetails`. Así el
celular sigue comparándose normalizado y el nombre se corrige también en cada
mostrador donde trabaja. El panel agrega lo que la persona NO puede tocar: el
documento (el caso real es el DNI mal tecleado en un mostrador) y el correo (el
caso real es el dueño que no puede entrar porque su correo se escribió mal en el
alta). Lo corrige quien vio el carné, y queda en el registro quién fue.

El registro guarda **qué campos** cambiaron, no sus valores. Con un gimnasio se
guardaba el antes y el después; con una persona eso sería conservar para siempre
los datos que la política promete borrar con su cuenta.

### El baneo muerde en dos puertas, y solo en esas dos

Toda la api se entra por uno de dos sitios: `AuthGuard` (una sesión de Sinchi) o
`FirebaseVerifier.verify` (un token de Google — el login, la reserva desde el
directorio, el chat, el alta de un local). El baneo se comprueba en esos dos y en
ningún otro. La alternativa eran las dieciocho llamadas a `verify` repartidas por
los controladores, que son dieciocho sitios donde olvidarlo — y el olvido no
falla: deja entrar.

El guard corre en cada petición de la app, incluida cada marca en la puerta, así
que no podía costar un viaje a Neon. `AccountBans` carga la lista de baneos vivos
—son pocos, es una medida contra abusos— y la reusa medio minuto. El precio: un
baneo tarda hasta 30 segundos en llegar a las otras instancias de Cloud Run (la
que lo puso se entera al instante). Se paga.

Una sesión abierta de un baneado responde **401**, no 403. La app suelta la
sesión ante un 401 y no hace nada ante un 403: con un 403 la persona se quedaría
dentro viendo un error en cada pantalla. Con 401 vuelve al login, intenta entrar,
y ahí `verify` le responde 403 con el motivo. No hizo falta tocar la app.

Banear **no toca nada de la persona**: su ficha sigue en el padrón, sus pagos en
la caja, y su gimnasio la puede seguir marcando a mano. Pierde la app. Si trabaja
en un gimnasio, el panel lo avisa antes con los nombres: para sacar a un local lo
correcto es suspender el gimnasio, no a su dueño.

### Eliminar tenía que cumplir una promesa que el esquema no dejaba cumplir

`sinchi.fit/eliminar-cuenta` promete, desde el 4 de septiembre, borrar todo lo
que identifica a la persona y **conservar los pagos sin decir de quién**, porque
el gimnasio tiene que cuadrar su caja y responder ante la SUNAT. La 0016 dejó la
solicitud de baja esperando a «quien puede comprobar que corresponde», y nadie la
ejecutaba. Al escribir el borrado aparecieron tres cosas que lo impedían, y las
tres las arregla la migración 0027:

- **`charges.membership_id` era CASCADE.** Borrar la ficha se llevaba la caja
  entera del gimnasio. El borrado suelta los cobros ANTES de borrar la ficha.
- **`charges_membership_unless_walk_in` exigía ficha** en toda mensualidad y
  matrícula. Se relajó solo para el cobro anonimizado con fecha
  (`anonymized_at`): en cualquier otro caso, una mensualidad sin ficha sigue
  siendo un error y el CHECK lo sigue parando.
- **La solicitud de baja colgaba de la persona con CASCADE**: ejecutarla borraba
  la prueba de haberla ejecutado, que era justo para lo que la 0016 guardó
  `resolved_at`. Ahora pasa a `set null` y la fila se queda con sus dos fechas.

Y una cuarta que solo apareció corriendo la prueba: una invitación ya usada
guarda el nombre, el documento y el correo de quien la usó, y un CHECK exige que
diga quién fue. No podía soltarse; tenía que irse, y es lo que la política pide.

El borrado entra gimnasio por gimnasio con `adoptTenant`, en UNA transacción: el
aislamiento por tenant no se toca (§21), y una transacción por gimnasio dejaría
una baja a medias si fallara la tercera. Reservas, inscripciones y
conversaciones se borran aunque su ficha pase a null sola, porque copian el
nombre y el celular al crearse.

Quien trabaja en un gimnasio no se elimina desde aquí: su fila de `staff` es la
que abre ese local. Primero sale del equipo, o se elimina el gimnasio.

### Firebase, al final y sin deshacer nada

La política promete borrar también «la cuenta con la que entras», y esa vive en
Firebase. Borrarla necesita credenciales que escriben, y este servicio nació solo
para verificar. Así que se intenta DESPUÉS de la transacción, y si falla no
deshace nada: la pantalla lo dice con el uid, porque falta un paso a mano en la
consola de Firebase y ese es el único momento en que alguien lo va a ver.

### El baneo sobrevive a la baja

Borrar el usuario de Firebase hace que la misma cuenta de Google vuelva con un
uid NUEVO. Con solo el uid, eliminarse la cuenta sería la forma de quitarse un
baneo. Por eso `account_bans` guarda también el correo verificado de la cuenta de
Google —sacado de `account_claims`, que lo copió del token, y no de
`users.email`, que lo teclea el mostrador y podría ser de otra persona— y se
queda después de la baja.

Es la única cosa que sobrevive a una baja y dice algo de la persona: su correo y
un motivo, en una fila de baneo. **La política publicada no lo menciona.** Es una
excepción razonable —prevenir el abuso es un interés legítimo— pero es una
excepción, y la página de `/eliminar-cuenta` debería decirlo.

## Entrar con Apple, y por qué no era opcional

La 1.0.0 volvió rechazada el 2026-09-25 por la **directriz 4.8**: una app que
ofrece un login de terceros tiene que ofrecer además uno que limite los datos al
nombre y el correo, que permita **esconder el correo**, y que no recoja el uso de
la app para publicidad. Sinchi ofrecía Google y nada más.

Se descartó la salida barata —quitar «Entrar con Google» y quedarse solo con
correo y contraseña, que también cumple porque ya no habría login de terceros—:
Google es como entra la mayoría, y cambiar una pantalla de acceso para esquivar
una revisión es pagar con el producto una deuda que se salda con una tarde de
trabajo.

**El backend no cambió ni una línea**, y esa es la parte que conviene recordar:
`signInWithGoogle` nunca verificó un token de Google, verifica un **ID token de
Firebase** (`firebase.verify`), y a Firebase le da igual qué proveedor lo
produjo. Añadir Apple fue habilitar el proveedor en Firebase y mandar el token
por el mismo `accounts:signInWithIdp` con otro `providerId`. El nombre del método
quedó mintiendo un poco; se renombra cuando haya un tercer proveedor y el patrón
sea evidente.

**El nonce es a dos tiempos y es la única trampa real.** A Apple se le manda el
SHA-256 del nonce y a Firebase el nonce **en crudo**: Firebase rehace el hash y
lo compara con el que viene firmado dentro del token de Apple. Mandar el mismo
valor a los dos lados responde `MISSING_OR_INVALID_NONCE`.

**Dos sitios hay que habilitar, no uno.** La capacidad *Sign in with Apple* va en
el App ID (`fit.sinchi.app`) **y** en el binario (`ios.usesAppleSignIn`). Con una
sola, el botón se dibuja y `signInAsync` falla con un error de autorización. La
del App ID además exige elegir una configuración de consentimiento, o la api
responde 409 «Please select at least one configuration».

**El botón es el nativo de Apple**, no uno del sistema de diseño: su guía manda
usar el suyo, y dibujar una manzana en un botón propio es motivo de rechazo. Solo
se ajusta el radio, el alto y el color, que se invierte con el tema.

Y el **nombre solo llega en la primera autorización**. Después viene vacío,
porque quien ya autorizó no vuelve a ver la pantalla de consentimiento. Se guarda
en el alta o se pierde: no hay forma de volver a pedírselo a Apple.

El otro punto del rechazo, la **2.1(b)**, no era código sino una pregunta sobre
el modelo de negocio: Apple quería saber qué se cobra. La respuesta es que nada
dentro de la app —las membresías son un servicio físico que se paga en el
mostrador, y la 3.1.3(e) dice que eso NO puede ir por compra integrada—. El
borrador que se le mandó está en `store/appstore/respuesta-2-1-b.txt`.

## Culqi y la promesa que le hicimos a Apple

Al contestar la **2.1(b)** del rechazo del 2026-09-25 hubo que decirle a Apple qué
se cobra, y la respuesta tiene dos mitades que **no** se rigen por la misma regla.
La respuesta literal quedó en `store/appstore/respuesta-2-1-b.txt`; esto es lo
que obliga.

**El alumno pagando su membresía con tarjeta es terreno firme.** Lo que compra es
entrar a un local y entrenar: un servicio físico, consumido fuera de la app. La
**3.1.3(e)** no es que lo permita, es que **prohíbe** cobrarlo por compra
integrada. Culqi ahí es lo correcto y no hay nada que negociar.

Y hay un detalle del montaje que es el mejor argumento de todos, así que va
dicho a Apple con todas las letras: **cada gimnasio conecta SU PROPIA cuenta de
comercio de Culqi**, que su dueño configura dentro de Sinchi, y el dinero cae
directo a la cuenta bancaria de ese gimnasio. Sinchi no lo retiene, no lo enruta,
no se queda una parte y **no es el comerciante**: es el software que anota que se
pagó. Eso cierra de golpe la sospecha que un revisor tiene por defecto —que la
app sea un intermediario cobrando por dentro— y no se sostiene con una promesa,
se sostiene con quién está en la cuenta.

**La cuota que el gimnasio le paga a Sinchi es la delicada**, y de ella salió un
límite que hay que respetar al construirla:

> **La app de iOS no vende, no ofrece, no anuncia y no enlaza la suscripción de
> Sinchi.** Se compra en `sinchi.fit`, y punto.

Eso es lo que se le dijo a App Review palabra por palabra, y es lo que sostiene
que sea un servicio B2B vendido a empresas y no contenido digital vendido a un
consumidor dentro de la app. Un botón de «Suscríbete a Sinchi» en el panel del
dueño, o hasta un texto que diga «contrata el plan Pro en nuestra web», convierte
la respuesta en falsa y le da a Apple motivo para exigir compra integrada —con su
30%— o para rechazar por haberlo declarado mal, que es peor porque queda en el
historial.

La quinta pregunta de Apple —«¿es un servicio empresarial vendido a usuarios
sueltos, consumidores o familias?»— iba exactamente a esto. Se contestó lo que es
verdad: se les vende a gimnasios, que son negocios. Mientras el alta de ese cobro
viva en la web y la app solo refleje el estado, la respuesta se sostiene.

**Y el alumno nunca le paga a Sinchi.** Le paga a su gimnasio. Si algún día eso
cambia, esta respuesta deja de ser cierta y hay que volver a hablar con Apple
antes, no después.

---

## Avisos al teléfono (push): por Expo, a todo el staff, y encendidos por build

Un gimnasio pidió «que llegue notificación y correo cuando un alumno se
inscriba». El correo salía —con el asunto equivocado, «Clase de prueba» para
todo, arreglado aparte— y el push no existía: §7, §8, §12 y la morosidad lo
venían dejando pendiente. Esto es el canal, y su primer uso son las reservas
desde el directorio. El chat y la morosidad son los siguientes; el canal ya
está.

**Por Expo y no por FCM directo**, aunque la api ya tiene `firebase-admin`. Con
FCM serían dos canales —APNs para iOS, FCM para Android— y dos formatos de
token; con Expo es una petición HTTP para los dos, y las llaves de Apple y de
Google viven en EAS, donde ya están las de firma. El envío no puede tumbar lo
que lo llama, igual que el correo: la reserva existe aunque Expo esté caído.

**Una fila por teléfono, con el token de clave** (`push_devices`, 0029), fuera de
`TENANT_SCOPED_TABLES` como la baja de cuenta: el teléfono es de la persona. El
token es del aparato y no de quien lo usa, así que al cambiar de sesión en el
mostrador pasa a quien entró. Con la clave en `(persona, token)` el teléfono
quedaría a nombre de los dos, y quien terminó su turno seguiría recibiendo en su
casa los avisos del local. Al cerrar sesión se quita —antes de soltar el token,
porque después ya no hay sesión que lo pida—, y el que Expo da por
desinstalado (`DeviceNotRegistered`) se borra al primer rechazo.

**Va a todo el staff del local, no solo al dueño**, al revés que el correo. El
correo es un resumen que se lee después; el aviso es para que alguien actúe
—escribirle a quien reservó, prepararle sitio—, y eso lo hace quien está en el
mostrador. El título es el mismo asunto del correo (`bookingSubject`) y el aviso
abre Reservas.

**El permiso se pide en el modo staff y después de cargar**, no al abrir la app:
es donde hoy hay algo que avisar, y un permiso sobre una pantalla que todavía
dice «Trayendo…» se lee como que la app pide antes de enseñar. Al alumno no se
le interrumpe por avisos que todavía no existen.

**Se enciende por build, con `SINCHI_PUSH=1`.** El plugin de
`expo-notifications` añade el entitlement `aps-environment`, y un binario con él
no firma con un perfil que no lo tenga: activar Push en el App ID invalida el
perfil existente, y fue lo que tumbó el build de Entrar con Apple a los diez
minutos. Sin la variable el binario sale como antes y la app no pide un permiso
para avisos que no llegarían.

Ojo: **no listar el plugin no basta.** `@expo/prebuild-config` aplica el de
`expo-notifications` por su cuenta en cuanto el paquete está instalado, y así
murió el primer build con esto (el 14). Apagado, `app.config.ts` además quita
`aps-environment` de los entitlements; se comprueba con
`npx expo config --type introspect | grep aps-environment`, que tiene que dar
nada sin la variable. Para encenderlo hacen falta, en este orden:

1. la capacidad **Push Notifications** en el App ID `fit.sinchi.app`, y rehacer el
   perfil de App Store (el procedimiento está en las notas de firma);
2. una **llave de APNs** en EAS — se crea con la sesión de Apple, en
   `eas credentials` → iOS → Push Notifications;
3. en Android, la **llave de FCM V1** en EAS y el `google-services.json` como
   variable de tipo archivo `GOOGLE_SERVICES_JSON` (ver `app.config.ts`);
4. `SINCHI_PUSH=1` en el `env` del perfil `production` de `eas.json`, y un binario
   nuevo. No hay `expo-updates`: el push llega con la versión siguiente, no antes.

El módulo nativo se carga solo si el binario lo trae (`requireOptionalNativeModule`).
Un `try` alrededor del `require` no alcanzó: Metro reporta el error del módulo como
no capturado y pinta la pantalla roja igual en cualquier dev client anterior.

**Lo que no hace todavía:** no lee los *receipts* de Expo (el segundo paso, que
dice si APNs o FCM entregaron de verdad); con los *tickets* basta para limpiar los
teléfonos muertos, que es lo que ensucia.

---

## El segundo rechazo de Apple: la baja que no abría, y el alta de gimnasios

La 1.0.0 (build 13) volvió el 2026-09-29 con cuatro puntos. La respuesta entera
está en `store/appstore/respuesta-2026-09-29.txt`.

**5.1.1(v), la baja de cuenta, era un fallo nuestro y doble.** `delete-account`
no estaba en ninguna lista del `SessionRouter`, así que «Eliminar mi cuenta»
rebotaba en silencio a las pestañas con cualquier sesión —el revisor la tocó y
no pasó nada—; y la cuenta recién creada con Google o con Apple, que todavía no
está en ningún padrón, ni siquiera tenía el enlace. Esa cuenta ahora se borra en
el acto (`POST /account/delete`): no tiene ficha ni cobros en ningún gimnasio,
solo reservas y conversaciones, y es lo mismo que el panel ya borraba. La de
quien tiene ficha sigue siendo la solicitud de 30 días, porque la caja del
gimnasio no se puede borrar con ella.

**3.1.1, el alta de gimnasios, se defiende y no se quita** (decisión de Mathyu,
2026-10-05) por la 3.1.3(c), *Enterprise Services*: Sinchi se vende a
organizaciones para su personal, no a consumidores. Con dos cosas dichas como
son, porque las notas anteriores afirmaban lo contrario: **el alta de iOS sí
enseña los planes de Sinchi con su precio** y deja elegir uno, y **el RUC es
opcional**. Lo que sostiene la defensa es que nada se paga dentro de la app, que
el cobro es a la empresa y por transferencia, y que hay un plan gratis hasta 10
alumnos. Si Apple insiste, la salida ya está dicha en la respuesta: quitar el
alta de iOS.

**4.4, widgets: la app no tiene ninguno.** El IPA del build 13 no trae ninguna
extensión (`unzip -l` sin un solo `.appex`). Se le pregunta a Apple qué vio.

**La revocación de «Entrar con Apple», sin guardar tokens de Apple.** Apple espera
que borrar una cuenta creada con Apple la desvincule de su Apple ID, y borrar el
usuario de Firebase no lo hace: hace falta su REST API (`/auth/revoke`) con un
token de Apple. Lo corriente es canjear y guardar uno al entrar; aquí se pide en
el momento de la baja. Si la cuenta es de Apple, la api responde 409
`apple_authorization_required` ANTES de borrar nada, la app abre la hoja de
Apple y repite con el código, y la api lo canjea y lo revoca en la misma
petición (`AppleRevocation`). Así no queda en la base una credencial de Apple de
cada persona que haya que proteger y borrar con ella.

En la baja de 30 días la revocación va al PEDIRLA: quien la completa es el panel,
semanas después, y para entonces no habría código fresco. Nada de esto frena una
baja: sin la llave, con Apple caída o desde Android (no hay hoja de Apple), la
cuenta se borra igual y la respuesta dice por qué no se revocó.


## El alta de gimnasios se muda a la web

Decisión de Mathyu, 2026-10-19: **un gimnasio se da de alta en `sinchi.fit/registrar`
y en ningún otro sitio.** La app ya no registra gimnasios en ninguna plataforma.

**Lo que pasó antes.** Apple rechazó la 1.0.0 cuatro veces por la 3.1.1 con el
mismo párrafo —«the app includes an account registration feature for businesses
and organizations»— y nunca dijo qué pantalla veía. Se probó todo lo que cabía
sin mover el alta: defenderla por la 3.1.3(c) (2026-10-05, ver la sección
anterior), quitarla solo de iOS (2026-10-15, `GYM_SIGNUP_IN_APP`), quitar también
el precio de Sinchi y el canje de códigos del padrón del dueño (el mismo día), y
quitar el anuncio de la portada del login, que seguía diciendo «Tu gimnasio y tus
alumnos» y «Cobro automático» encima de «Crea tu cuenta» (2026-10-19, build 19).
Cada vuelta son cuatro o cinco días de cola, y mientras tanto un dueño que solo
tiene iPhone no podía crear su gimnasio de ninguna manera: el alta de iOS era la
única web que no existía.

**Por qué a la web y no «solo en Android».** Dejarla en Android resolvía a Apple
y nada más: seguía sin haber un sitio para el dueño con iPhone, y quedaban dos
flujos de alta —uno por plataforma— que había que revisar por separado cada vez
que cambiara un campo. Un gimnasio nace en un solo sitio, y ese sitio es el que
no depende de ninguna tienda. La web además ya tenía la mitad del trabajo hecho:
canjea Google y correo contra Identity Toolkit en el servidor, y guarda la sesión
del dueño en una cookie `httpOnly` (§18).

**Cómo es.** Dos pasos, los mismos que tenía la app y por la misma razón —primero
se vende y después se pide—. El primero crea la cuenta de Firebase (Google, o
correo y contraseña: `signUpWithEmail`, que si el correo ya existe intenta
ENTRAR con esa contraseña antes de decir nada) y deja el ID token en una cookie
`httpOnly` de cincuenta minutos (`src/signup/session.ts`): con él se firma el
segundo paso, que es `POST /gyms/signup`, la misma ruta que usaba la app, sin
cambios en la api. Las reglas del formulario son las de `@sinchi/shared`
(`checkRuc`, `checkPhoneNumber`, `checkGymLink`), corridas en la Server Action
antes de viajar, para que el motivo salga con la misma frase que daría el 400.
Si la api acepta, la sesión de dueño que devuelve se escribe en la cookie del
panel y el dueño aterriza en `/registrar/listo`.

**Lo que la web no hace, a propósito.** Ni el pin del mapa ni el logo: los dos
se ponen mejor desde la app con el local ya creado («Ubicación» y «Logo y
redes»), y pedirlos en el alta alargaba el formulario para algo que no bloquea
nada. Tampoco crea planes ni horario, porque el panel web no los edita: por eso
`/registrar/listo` manda a la app con la lista en la mano —sin horario el local
sale en el directorio como «0 clases por semana», y sin plan no se puede
inscribir a nadie—. El día que el panel edite «Clases y precios», esa página
cambia de destino.

**Lo que queda en la app.** En Android, una tarjeta que abre
`sinchi.fit/registrar` en el navegador, en los tres sitios donde estaba el alta
(la portada del login, Mi cuenta y el final del directorio): Google Play no lo
objeta y es una puerta real de venta. En iOS no hay tarjeta ni enlace
(`GYM_SIGNUP_LINK_IN_APP`): la 3.1.1 prohíbe igual el botón que enlaza a comprar
fuera, y además desmentiría lo que se le dijo a Apple en las notas. La pantalla
`gym-signup` y su código del lado de la app (`registerGym`, `signUpGym`, el
buscador de direcciones de Places y `useDebounced`) se borraron: el flujo entero
vive en `apps/web/src/signup` y `apps/web/components/signup`.

## La web se puede publicar en Cloudflare Workers

**Qué.** `apps/web` compila además con OpenNext (`pnpm cf:build`) y se publica
con `pnpm cf:deploy` como el Worker `sinchi-web`. `pnpm build` sigue igual, así
que Vercel y la CI no notan nada mientras el dominio no se mueva.

**Lo que hubo que decidir.**

- **Next 16.5.3.** Con la 16.3.3 el build ya fallaba al bajar las fuentes de
  Google en un entorno limpio.
- **El build de Cloudflare va con webpack** (`open-next.config.ts`). OpenNext
  toma `apps/web` como raíz, porque ahí está el lockfile, y Turbopack no sale de
  su raíz a buscar `@sinchi/shared` y `@sinchi/ui`.
- **`apps/web/pnpm-workspace.yaml` existe solo por `allowBuilds`**: pnpm 11
  corta la instalación si `esbuild` y `workerd` no están autorizados.
- **Se publica con `opennextjs-cloudflare deploy`, nunca con `wrangler deploy`
  a secas**: el primero sube también las páginas prerenderizadas. Sin ellas
  `/og.png` se dibuja en el momento y sale con otra letra.
- **El Worker corre junto a la api** (`placement`, us-east4): el panel le hace
  varias llamadas por página.

`FIREBASE_API_KEY` y `NEXT_PUBLIC_GOOGLE_CLIENT_ID` se cargan en el panel de
Cloudflare; los otros dos valores no son secretos y viven en `wrangler.jsonc`.
