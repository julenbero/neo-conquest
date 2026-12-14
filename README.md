# 🎮 Neo-District Conquest

![Phaser 3.90](https://img.shields.io/badge/Phaser-3.90-3b82f6) ![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6) ![Vite 6](https://img.shields.io/badge/Vite-6-646cff) ![AWS SAM](https://img.shields.io/badge/AWS-SAM-ff9900)

Juego táctico cenital 2.5D de **conquista de distritos** ambientado en la cyberpunk **Neo-Andes Megacity**. Combina estrategia territorial por turnos, acción urbana en tiempo real, un escuadrón de 4 runners, vehículos conducibles, recompensas, ranking online y una canción bélica sintetizada con Web Audio.

![Menú principal](docs/images/menu.png)

---

## 📸 Capturas del juego

| Menú principal | Mapa estratégico |
|---|---|
| ![Menú principal](docs/images/menu.png) | ![Mapa estratégico](docs/images/strategy.png) |

| Acción en distrito | Modal de recompensas |
|---|---|
| ![Acción en el distrito](docs/images/action.png) | ![Modal de recompensas](docs/images/reward-modal.png) |

| Reglas del juego con iconos |
|---|
| ![Reglas del juego](docs/images/rules.png) |

---

## 🧑‍🚀 Personajes

El jugador controla **un runner activo** y cambia entre los demás con `1–4` o clic en su tarjeta HUD. Cada runner conserva su HP, escudo, arma y munición.

| Rex — Tanque | Val — Netrunner | Kai — Contrabandista | Chip — Médica |
|---|---|---|---|
| <img src="public/assets/images/runner_rex.png" width="220" alt="Rex"> | <img src="public/assets/images/runner_val.png" width="220" alt="Val"> | <img src="public/assets/images/runner_kai.png" width="220" alt="Kai"> | <img src="public/assets/images/runner_chip.png" width="180" alt="Chip"> |
| Escudo Balístico | Sobrecarga EMP | Sprint / Nitro | Nano-Dron de reparación |

![Rejilla completa de runners](public/assets/images/runner_grid.png)

### Enemigos

![Rejilla de enemigos](public/assets/images/enemy_grid.png)

---

## 🚙 Vehículos

El blindado conducible se desbloquea con el control remoto del distrito, se maneja con `WASD` y tiene tiempo limitado de uso. Las vistas direccionales se seleccionan por sectores de 45° sin deformar su proporción.

![Rejilla de vehículos y helicópteros](public/assets/images/vehicle_grid.png)

| Blindado | Policía |
|---|---|
| <img src="public/assets/images/vehicle_armored.png" width="320" alt="Blindado"> | <img src="public/assets/images/vehicle_police.png" width="320" alt="Vehículo policial"> |

---

## 🕹️ Cómo jugar

1. **Inicia sesión, crea una cuenta o juega como invitado** cuando la conexión esté disponible.
2. En el **mapa estratégico**, selecciona un distrito para ver tropas `[XX]`, fortaleza, amenaza e ingresos.
3. **REFORZAR** (1 punto), **INCURSIONAR** (ataque automático) o **LAUNCH RAID** para jugar la incursión en tiempo real.
4. En la calle: elimina a todos los hostiles para conquistar el distrito; si caen los 4 runners, la misión fracasa.
5. Recoge créditos y utilidad en los pickups, reclama el botín de conquista y publica tu puntuación si iniciaste sesión.

| Acción | Controles |
|---|---|
| Moverse / conducir | `W A S D` |
| Apuntar / disparar | Ratón / clic izquierdo |
| Recargar | `R` |
| Habilidad especial | `Espacio` o `Q` |
| Cambiar runner | `1–4` o clic en la tarjeta HUD |
| Entrar/salir del vehículo | `E` |
| Menú | Flechas o `W/S` + `Enter`, `Esc` para volver |

Detalle completo de reglas en el panel **REGLAS DEL JUEGO** del menú principal.

---

## 🧱 Stack tecnológico

| Capa | Tecnología |
|---|---|
| Motor / render | **Phaser 3.90** — Arcade Physics, cámaras, partículas, tweens |
| Lenguaje | **TypeScript** estricto (`strict`, `noUnusedLocals/Parameters`) |
| Bundler / dev server | **Vite 6** |
| UI | Canvas Phaser + DOM/CSS para el HUD de acción |
| Audio | **Web Audio API** — SFX, música y ambiente sintetizados, sin archivos de audio |
| Persistencia local | `localStorage` — campaña, inventario, sesión de ranking y silencio |
| Backend | **AWS SAM + Lambda (Node.js 20) + API Gateway** |
| Persistencia cloud | **DynamoDB** — estado de turno y tabla de jugadores |
| IA táctica | **Amazon Bedrock** para movimientos rivales, con heurística local de respaldo |
| Identidad | **Amazon Cognito** — User Pool por email y JWT verificado con JWKS |
| Assets | PNG/sheets ilustrados en `public/assets/images/` |

---

## ☁️ Arquitectura AWS

```text
┌────────────────────────────── Frontend (SPA Phaser) ──────────────────────────────┐
│  Menú ──► Estrategia ◄──► Acción en distrito                                      │
│    │           │                  │                                               │
│    │           └─ localStorage: campaña, inventario, sesión de ranking, silencio  │
│    └─ Cognito (registro / confirmación / login)                                   │
└──────────────┬───────────────────────────────┬────────────────────────────────────┘
               │                               │
               ▼                               ▼
     API Gateway (REST)              Cognito User Pool
     ├─ GET  /world-state            └─ JWT (RS256) para POST /scores
     ├─ POST /turn
     ├─ POST /conquests
     ├─ GET  /ranking
     └─ POST /scores
               │
     ┌─────────┴──────────────────────────────┐
     ▼                                        ▼
 TurnFunction (Lambda)                RankingFunction (Lambda)
 ├─ DynamoDB: neo-district-world       ├─ DynamoDB: neo-district-players
 └─ Amazon Bedrock (movimientos)       └─ GSI ScoreIndex (partition + score)
```

### IAM aplicado en la plantilla SAM

- La función de **turno** solo puede hacer CRUD sobre `neo-district-world` y invocar el modelo de Bedrock configurado.
- La función de **ranking** solo puede hacer CRUD sobre `neo-district-players`.
- El frontend habla con Cognito mediante la API pública JSON-RPC —sin SDK de Amplify— y guarda la sesión en `localStorage`.
- `POST /scores` verifica firma RS256 contra el JWKS del User Pool, emisor, audiencia/cliente y expiración antes de escribir.
- El frontend se despliega en **S3 + CloudFront** —bucket privado con OAC, HTTPS y fallback SPA— aprovisionados por el mismo stack SAM; tras `sam deploy`, se publica con `./scripts/deploy-frontend.sh`.

### Variables de entorno

```env
VITE_AWS_API_URL=https://<api-id>.execute-api.<region>.amazonaws.com/Prod
VITE_AWS_REGION=us-east-1
VITE_COGNITO_USER_POOL_ID=us-east-1_xxxxxxxxx
VITE_COGNITO_CLIENT_ID=<app-client-id>
```

Sin estas variables el juego funciona igual en local: el menú muestra `LOCAL FALLBACK`, el botón Ranking permanece oculto y los turnos se simulan en el cliente.

> El mundo territorial compartido se sincroniza con `GET /world-state`, `POST /turn` y `POST /conquests`: cada conquista publicada actualiza el snapshot global que verán los demás clientes al cargar el mapa.

---

## 🚀 Puesta en marcha

### Frontend

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc --noEmit + vite build
```

### Backend AWS

```bash
cd backend/aws
npm install
sam build
sam deploy --guided
```

Al terminar el despliegue, copia los outputs `ApiBaseUrl`, `UserPoolId` y `UserPoolClientId` a un `.env.local` en la raíz del frontend —ver tabla de variables más arriba—.

### Verificación útil

```bash
node scripts/verify-vehicle-scaling.mjs   # escala por eje largo de los vehículos
```

---

## 🗂️ Estructura del repositorio

```text
neo-district-conquest/
├── docs/images/                  # Capturas para este README
├── public/assets/images/         # Sprites, rejillas e ilustraciones del juego
├── backend/aws/                  # SAM: turnHandler + rankingHandler
├── scripts/                      # Utilidades de verificación
├── src/
│   ├── main.ts                   # Arranque Phaser (RESIZE, 100% viewport)
│   ├── scenes/                   # MainMenuScene, StrategyScene, StreetActionScene
│   ├── systems/                  # Jugador, armas, vehículos, enemigos, multitud,
│   │                             # helicópteros, pickups, texturas, sonido…
│   ├── services/                 # awsService (turnos) y rankingService (Cognito/ranking)
│   ├── ui/                       # HudOverlay DOM y RewardModal
│   ├── data/                     # districts.json (15) y squad.json (4/6/4)
│   └── types/                    # Tipos estratégicos y de combate
└── README.md                     # Este documento
```

---

## 🎁 Recompensas

- **De distrito (calle):** dinero de 100¢ a 1800¢, escudo, vida, energía, control remoto del vehículo, cambio de arma y munición completa.
- **Globales (conquista):** 2–4 recompensas por distrito tomado, créditos extra e Insignia de Conquista, con inventario persistente.
- **Ranking:** puntuación = distritos×1000 + créditos + guarniciones×25 + fortificaciones×100, publicada solo con sesión iniciada.

---

## 🔭 Mejoras futuras para este README

Lo que me gustaría añadir a este archivo en próximas iteraciones:

- Un **GIF o WebM corto** del bucle completo: menú → mapa → raid → modal de recompensas.
- Capturas en **móvil/vertical** y de pantallas con distinta resolución, para mostrar el comportamiento responsive.
- Badges de **CI/estado de build** y despliegue, cuando exista pipeline continuo.
- Tabla ampliada de **personajes y enemigos** con stats, habilidades y contras.
- Sección de **FAQ/troubleshooting** de AWS: variables, despliegue, errores JWT/CORS y modo local.
- Sección de **créditos y licencias** de assets, con origen de cada rejilla ilustrada.
- **Changelog** enlazado por versiones y capturas por hito de desarrollo.

---

## 📚 Documentación del proyecto

- [`backend/aws/README.md`](backend/aws/README.md) — despliegue y contrato del backend SAM.
