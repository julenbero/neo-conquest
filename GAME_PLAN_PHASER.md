# 🎮 GAME_PLAN.md — NEO-DISTRICT CONQUEST (Phaser 3 + TypeScript + AWS Hackathon)

> **Propósito del documento:** Especificación técnica completa, documento de diseño de juego (GDD) y hoja de ruta dual (**MVP de 3 Días para Hackathon AWS** + **Versión Completa Post-Hackathon**), optimizada para ejecutarse por módulos con agentes locales (`OpenCode + Ollama`) o en la nube (`GitHub Copilot` / `Amazon Q Developer`).
> **Stack Tecnológico:** Web Browser (HTML5 / TypeScript / Vite / Phaser 3 Arcade Physics / Tailwind CSS / AWS Cloud).

---

## 1. Visión General y Bucle Principal (Core Loop)

**Neo-District Conquest** fusiona tres pilares clásicos en una experiencia cenital (*top-down*) 2D/2.5D con estética *cyberpunk* neón:
1. **Estrategia Territorial (*Risk*):** Mapa global de *Neo-Andes Megacity* dividido en distritos interconectados, gestión de créditos, refuerzos de guarnición, diplomacia/reputación y turnos de facciones rivales.
2. **Caos Urbano Cenital (*GTA 2*):** Calles vivas con tráfico vehicular, peatones, robo de autos en tiempo real con física de derrape, atropellos, nivel de búsqueda policial (*Heat Level* de 1 a 5 estrellas) y contratos secundarios.
3. **Acción Táctica de Escuadrones (*Cyberdogs*):** Despliegue de un escuadrón personalizable de 4 *runners* especializados con roles definidos, compra previa de armamento e implantes cibernéticos, escudos de energía y combate en tiempo real.

### Bucle de Juego (Core Loop)
```text
[FASE ESTRATÉGICA (Mapa de Distritos Neón — StrategyScene)]
   ├── Recaudar Créditos e Investigación por distritos controlados
   ├── Reforzar guarniciones / Sabotear / Comprar armas e implantes (squad.json)
   └── Declarar invasión a distrito adyacente (districts.json)
          │
          ▼ (Transición de Escena Phaser 3)
[FASE TÁCTICA (Acción Cenital en Calle — StreetActionScene)]
   ├── Despliegue de Escuadrón (4 Runners) + Refuerzos IA (según tropas invertidas)
   ├── Combate en tiempo real, robo de vehículos, hackeo y contratos secundarios
   └── Captura del Nodo Central / Eliminación del Comandante Rival
          │
          ▼ (Retorno al Mapa Global + Sincronización AWS)
[ACTUALIZACIÓN DE TERRITORIO, MARCADOR CLOUD Y TURNO DE FACCIONES RIVAL]
```

---

## 2. Reglas Combinadas del Juego (Game Mechanics)

### 2.1. Capa Estratégica (Reglas estilo *Risk*)
* **Tablero (Megaciudad):** 7 distritos iniciales definidos en `src/data/districts.json` (escalables a 12 distritos en 4 macro-zonas: Zona Industrial, Distrito Corporativo, Barrios Bajos, Puerto Cibernético). Controlar sectores clave otorga bonificaciones pasivas (`reclutamiento`, `vehiculos`, `contrabando`, `creditos`, `tecnologia`, `hackeo`).
* **Tropas y Guarniciones:** Cada distrito tiene un valor numérico de guarnición (`garrison`) y nivel de fortificación (`fortificationLevel` de 1 a 3).
* **Resolución de Ataques:**
  * **IA vs IA:** Se resuelve mediante cálculo probabilístico ponderado por nivel de fortificación y número de tropas.
  * **Jugador vs IA (Atacando o Defendiendo):** Lanza `StreetActionScene`. Las tropas asignadas en el mapa estratégico definen las oleadas de aliados IA que acompañan al escuadrón del jugador.

### 2.2. Capa Táctica y Urbana (Reglas estilo *GTA 2* + *Cyberdogs*)
* **Control de Escuadrón:** El jugador controla directamente al líder activo con movimiento en 8 direcciones (`WASD`) y apuntado 360° hacia el puntero del mundo (`pointer.worldX`, `pointer.worldY`). Los otros 3 miembros siguen órdenes tácticas (`Seguir`, `Mantener Posición`, `Fuego Libre`) y pueden alternarse instantáneamente (`Teclas 1-4`).
* **Vehículos y Tráfico:** Cualquier vehículo en la calle puede ser robado (`Tecla E`). El escuadrón sube al vehículo; el conductor maneja con aceleración, freno/reversa y derrape (*drag* lateral), mientras los pasajeros disparan desde las ventanillas.
* **Sistema de Búsqueda (*Heat Level* 1 a 5):** Causar destrucción masiva o eliminar civiles alerta a *Aegis Corp Security*, enviando patrullas, drones y fuerzas especiales SW.A.T. cibernéticas.
* **Contratos Secundarios y Respeto:** Durante la batalla aparecen objetivos opcionales (ej. *"Hackear terminal de datos"* o *"Eliminar teniente de banda"*). Completarlos otorga créditos extra y sube la reputación con facciones neutrales.

---

## 3. Arquetipos de Personajes (`src/data/squad.json`)

| ID | Nombre / Clase | Rol Táctico | Arma Base | Habilidad Especial (Cooldown) | Sinergia Urbana |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `runner_rex` | **Rex** (Ejecutor Pesado) | Vanguardia y supresión | Cañón Rotativo Vulcan-X | **Escudo Balístico de Energía:** Bloquea 85% de proyectiles frontales por 5s. | Resiste explosiones y fuego de torretas. |
| `runner_val` | **Val** (Netrunner) | Guerra electrónica y sigilo | Subfusil PEM Viper | **Sobrecarga de Red:** Hackea torretas enemigas o reduce 1 estrella de *Heat*. | Abre puertas blindadas sin explosivos. |
| `runner_kai` | **Kai** (Contrabandista) | Movilidad y corto alcance | Escopeta de Plasma Striker | **Puenteo y Nitro:** Roba autos cerrados al instante y duplica velocidad/embestida. | Conducción experta y disparo vehicular. |
| `runner_chip` | **Chip** (Bio-Técnica) | Soporte y reconocimiento | Carabina de Pulso Aegis | **Dron de Reparación y Escaneo:** Regenera HP/escudos del equipo y repara autos. | Repara vehículos dañados en movimiento. |

---

## 4. Arquitectura Técnica (Phaser 3 + TypeScript + AWS)

Se mantiene una separación estricta entre **Datos (`src/data/`)**, **Simulación/Sistemas (`src/systems/`)**, **Escenas Phaser (`src/scenes/`)** y **Servicios Cloud (`src/services/`)**.

```text
neo-district-conquest/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── main.ts                     # Configuración de Phaser.Game (1280x720, Arcade Physics)
│   ├── data/
│   │   ├── districts.json          # Facciones, 7 distritos, adyacencias, coordenadas y jefes
│   │   └── squad.json              # 4 runners, 6 armas y 4 implantes
│   ├── types/
│   │   ├── game.ts                 # Tipos de estado global, facciones y distritos
│   │   └── combat.ts               # Tipos de runners, armas, vehículos y proyectiles
│   ├── core/
│   │   ├── GameState.ts            # Estado persistente (créditos, turnos, control territorial)
│   │   └── SaveSystem.ts           # Guardado en localStorage + sincronización con AWS
│   ├── scenes/
│   │   ├── BootScene.ts            # Carga de JSON y texturas procedurales neón
│   │   ├── StrategyScene.ts        # Mapa estratégico tipo Risk (7 distritos conectados)
│   │   └── StreetActionScene.ts    # Combate cenital tipo GTA 2 + Cyberdogs
│   ├── systems/
│   │   ├── PlayerController.ts     # Movimiento WASD + rotación hacia puntero del mundo
│   │   ├── WeaponSystem.ts         # Disparo, cadencia, dispersión, pool de balas y recarga
│   │   ├── VehicleSystem.ts        # Física arcade de conducción, entrada/salida (E) y atropellos
│   │   ├── SquadAISystem.ts        # IA de compañeros (seguir/cubrir) y enemigos por oleadas
│   │   ├── TrafficSystem.ts        # Tráfico autónomo y peatones (Post-MVP / Día 3)
│   │   ├── Pathfinding.ts          # Grilla A* ligera para navegación urbana (Post-MVP)
│   │   └── HeatSystem.ts           # Estrellas de búsqueda policial y refuerzos
│   ├── services/
│   │   └── awsService.ts           # Cliente API AWS (Amplify, Lambda/DynamoDB, Bedrock) con mock local
│   └── ui/
│       ├── StrategyUI.ts           # Paneles de facciones, tienda de armas/implantes y ataque
│       └── TacticalUI.ts           # Retratos de escuadrón, HP/Escudo, radar y Heat Level
```

---

## 5. Hoja de Ruta Dual: MVP Hackathon (3 Días) vs. Versión Completa

### Parte A: Plan Acotado de 3 Días (MVP Jugable + Demo AWS)
*Objetivo: Llegar a la presentación con un bucle jugable de principio a fin, sin errores y con arquitectura AWS real.*

* **Día 1 — Core de Acción Cenital (Fases 1 y 2 Base):**
  * [ ] Proyecto Vite + TypeScript + Phaser 3 (`1280x720`, `Arcade Physics` sin gravedad).
  * [ ] Mapa urbano `2400x2400` con cuadrícula neón y edificios bloqueadores (`StaticGroup`).
  * [ ] Controlador del jugador (`WASD` + rotación hacia el puntero) y seguimiento suave de cámara.
  * [ ] Sistema de armas leyendo `squad.json` con *pool* de proyectiles, cadencia, dispersión y recarga (`R`).
  * [ ] Vehículo manejable con aceleración, derrape, entrada/salida (`E`) y atropellos.
  * [ ] Cambio entre los 4 *runners* (`1-4`), habilidades activas con *cooldown* y enemigos básicos con HP/Escudo.
* **Día 2 — Capa Estratégica *Risk* + Integración AWS (Fase 3 y Cloud):**
  * [ ] `StrategyScene.ts` leyendo `districts.json`: visualización de los 7 distritos con bordes iluminados por facción y líneas de adyacencia.
  * [ ] Gestión de turnos: recaudación de créditos, refuerzo de guarniciones y ataque a distritos vecinos lanzando `StreetActionScene.ts`.
  * [ ] Despliegue del frontend en **AWS Amplify** (HTTPS público para que los jueces jueguen en vivo).
  * [ ] Conexión en `awsService.ts` (con respaldo offline automático) a **API Gateway + Lambda + DynamoDB** (estado global de conquista) y **Amazon Bedrock** (mensajes tácticos dinámicos del comandante enemigo al invadir un sector).
* **Día 3 — Mundo Vivo Esencial, Pulido y Demo (Fases 4 y 5 MVP):**
  * [ ] Sistema de estrellas policiales (*Heat Level* 1–5) enviando patrullas cuando hay explosiones o atropellos.
  * [ ] Efectos visuales neón (partículas de impacto/explosión) y audio sintetizado ligero con Web Audio API.
  * [ ] Pruebas de extremo a extremo, verificación de `npm run build` y ensayo de presentación.

### Parte B: Expansión Post-Hackathon (Versión Completa Original)
*Objetivo: Escalar el MVP hacia la visión completa sin presión de tiempo ni restricciones térmicas.*

* [ ] **Expansión Territorial:** Ampliar de 7 a **12 distritos agrupados en 4 macro-zonas** con bonificaciones pasivas por control continental y diplomacia entre facciones.
* [ ] **Navegación Avanzada (`Pathfinding.ts`):** Implementar algoritmo A* sobre grilla 2D para que los compañeros de escuadrón naveguen inteligentemente rodeando manzanas de edificios y buscando cobertura.
* [ ] **Ecosistema Urbano Vivo (`TrafficSystem.ts`):** Rutas de tráfico civil autónomo, semáforos, peatones que huyen de los tiroteos y torretas hackeables por *Val*.
* [ ] **Contratos Secundarios y Jefes Únicos:** Misiones dinámicas dentro de cada distrito y enfrentamientos contra los Comandantes definidos en `districts.json` con patrones de ataque propios y recompensas exclusivas.
* [ ] **Persistencias y Multijugador Asíncrono:** Guardado completo de campaña en `IndexedDB` + sincronización de temporadas globales en DynamoDB.

---

## 6. Microprompts de Ejecución — Fase 1 (Optimizados para Modelos Locales)

> **Regla de ejecución:** Ejecuta **un solo prompt por sesión** en `OpenCode + Ollama` (`qwen3.5:9b` o `qwen3-coder:14b`) usando gráficos procedurales (`generateTexture`), manteniendo el contexto ligero y cuidando la temperatura de tu MacBook Pro.

1. **Prompt 1.1 (Proyecto Base y Escena Vacía):**
   > Crea la estructura base del proyecto con Vite + TypeScript + `phaser`. Configura `src/main.ts` con `Phaser.AUTO`, resolución `1280x720` con escalado `FIT`, fondo oscuro `#0b0f19` y física `arcade` sin gravedad (`y: 0`). Crea una escena vacía `src/scenes/StreetActionScene.ts` y verifica que compile sin errores.
2. **Prompt 1.2 (Mapa Urbano Procedural y Colisiones):**
   > En `src/scenes/StreetActionScene.ts`, dibuja un mundo de `2400x2400` con fondo de asfalto oscuro y líneas de cuadrícula neón sutiles. Crea un `StaticGroup` de edificios bloqueadores (rectángulos con borde cian/magenta) distribuido como manzanas de ciudad y configura `this.cameras.main.setBounds(0, 0, 2400, 2400)`. No agregues aún jugador ni enemigos.
3. **Prompt 1.3 (Controlador del Jugador y Cámara):**
   > Crea `src/systems/PlayerController.ts` para un jugador circular con indicador frontal usando `Arcade.Sprite`. Implementa movimiento en 8 direcciones con `WASD` (velocidad `240`), rotación suave hacia las coordenadas del puntero en el mundo (`pointer.worldX`, `pointer.worldY`), colisión contra los edificios y seguimiento suave de cámara (`startFollow`) en `StreetActionScene.ts`.
4. **Prompt 1.4 (Sistema de Armas con Pool de Balas):**
   > Crea `src/types/combat.ts` y `src/systems/WeaponSystem.ts` leyendo el arma por defecto desde `src/data/squad.json`. Implementa un pool de proyectiles (`Phaser.Physics.Arcade.Group`), disparo continuo al mantener clic izquierdo respetando `fireRate` y `spread`, destrucción de balas al chocar con edificios o salir de rango, y recarga con tecla `R` según `magazineSize` y `reloadTime`.
5. **Prompt 1.5 (Vehículo Manejable con Entrada/Salida `E`):**
   > Crea `src/systems/VehicleSystem.ts` para un vehículo policial/blindado rectangular generado proceduralmente. Implementa aceleración (`W`), freno/reversa (`S`), giro proporcional a la velocidad (`A`/`D`) y fricción lateral (*drag*). Permite subir o bajar del vehículo con `E` cuando el jugador esté a menos de `70px`, ocultando al jugador al conducir y cambiando el seguimiento de la cámara al vehículo.
6. **Prompt 1.6 (Salud, Escudo, Atropellos y HUD de Depuración):**
   > Añade en `src/systems/PlayerController.ts` y `src/scenes/StreetActionScene.ts` barras simples de `HP` y `Shield` (absorbiendo primero el escudo), daño por impacto de bala o atropello a alta velocidad del vehículo, y 3 objetivos de prueba (*dummies* estáticos) en la calle para validar disparos, atropellos y recarga. Muestra un texto fijo en esquina superior izquierda con FPS, munición, HP/Escudo y estado (`A PIE` / `EN VEHÍCULO`).