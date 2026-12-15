# Backend AWS · Neo-District Conquest

Backend serverless mínimo para resolver el turno táctico de las facciones rivales.

## Estructura

- `turnHandler.ts`: Lambda `GET /world-state`, `POST /turn` y `POST /conquests` (Node.js 20+).
- `rankingHandler.ts`: Lambda `GET /ranking` y `POST /scores` con JWT de Cognito.
- `template.yaml`: SAM con `AWS::Serverless::Function`, tablas DynamoDB, Cognito, hosting S3 + CloudFront e IAM.
- `package.json`: dependencias del handler.

## Variables de entorno

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `TABLE_NAME` | No | Tabla DynamoDB de estado. Sin ella no se persiste nada y el turno sigue funcionando. |
| `BEDROCK_MODEL_ID` | No | Modelo de Bedrock. Por defecto `amazon.nova-lite-v1:0`. También se admite un id de Claude. |
| `BEDROCK_TIMEOUT_MS` | No | Timeout de la llamada a Bedrock en ms (por defecto `4000`). |
| `AWS_REGION` | Sí | Región de DynamoDB y Bedrock (la inyecta Lambda). |

## Despliegue

Requisitos: AWS CLI configurado, SAM CLI y Node.js 20+.

```bash
cd backend/aws
npm install   # obligatorio antes de sam build
sam build
sam deploy --guided   # stack neo-district-backend: API, ranking, Cognito y hosting
```

> Importante: no borres `.aws-sam/` entre `sam build` y `sam deploy`. Si lo borras —o partes de un clon limpio—, repite `sam build` inmediatamente antes de desplegar; en caso contrario SAM empaquetará los handlers `.ts` fuente y Lambda fallará al arrancar con *Cannot find module 'turnHandler'* / *Cannot find module 'rankingHandler'*.

> Nota: `esbuild` es una **dependencia regular** —no de desarrollo— porque el builder de SAM instala solo las dependencias de producción en su directorio temporal; si queda en `devDependencies`, `sam build` falla con *Cannot find esbuild*.

El stack también crea el bucket del frontend y la distribución CloudFront. Tras el primer despliegue, pública el build con:

> Si CloudFront devuelve *Your account must be verified before you can add new CloudFront resources*, abre un caso en AWS Support para verificar la cuenta o despliega primero sin hosting con `--parameter-overrides DeployFrontendHosting=false` y vuelve a desplegar con `true` tras la verificación.

```bash
./scripts/deploy-frontend.sh neo-district-backend <region>
```

Al terminar, usa estos outputs en el frontend (`.env.local`):

| Variable frontend | Valor del stack |
| --- | --- |
| `VITE_AWS_API_URL` | `ApiBaseUrl` (`https://.../Prod`) |
| `VITE_AWS_REGION` | Región del stack |
| `VITE_COGNITO_USER_POOL_ID` | `UserPoolId` |
| `VITE_COGNITO_CLIENT_ID` | `UserPoolClientId` |

El ranking requiere que los cuatro valores estén definidos. Sin ellos, el juego sigue en modo local y el panel muestra `LOCAL FALLBACK`.

> Bedrock requiere que el modelo esté habilitado en la cuenta/región. Si usas un
> *inference profile* (`us.amazon.nova-lite-v1:0`), ajusta `BedrockModelId` y el
> recurso IAM del `template.yaml`.

## Contrato

```bash
curl -X POST "$TURN_API_URL" \
  -H 'Content-Type: application/json' \
  -d '{
    "sessionId": "demo-01",
    "districts": [
      { "id": "d01_slums", "name": "Sector 01: Bajos de Neón", "owner": "player_runners", "garrison": 6, "neighbors": ["d02_industrial"] },
      { "id": "d02_industrial", "name": "Sector 02: Fundición Pesada", "owner": "iron_drifters", "garrison": 8, "neighbors": ["d01_slums"] }
    ],
    "lastAction": "incursión D05"
  }'
```

Respuesta:

```json
{
  "districts": [
    { "id": "d01_slums", "owner": "player_runners", "garrison": 5 },
    { "id": "d02_industrial", "owner": "iron_drifters", "garrison": 9 }
  ],
  "intelMessage": "Iron Drifters refuerza Fundición Pesada (+1) · Presión sobre Bajos de Neón (-1)",
  "source": "bedrock"
}
```

`source` vale `bedrock` si el modelo respondió con movimientos válidos o `fallback`
si no hay acceso al modelo, falló o superó el timeout. En ambos casos la respuesta
mantiene la misma forma y nunca rompe el turno del juego.

El snapshot resultante del turno también se guarda como mundo global (`GLOBAL_WORLD`):

- `GET /world-state` devuelve ese snapshot compartido si ya fue inicializado.
- `POST /conquests` con `{ sessionId, districtId, districts, lastAction }` publica una conquista del jugador en el mismo snapshot global. La Lambda valida que el distrito exista y que su dueño sea la facción del jugador antes de guardarlo.

## Ranking y login

- `GET /ranking` es público y devuelve hasta 50 entradas ordenadas por puntuación.
- `POST /scores` requiere `Authorization: Bearer <idToken de Cognito>`.
- La Lambda verifica el JWT contra el JWKS del User Pool y deriva el usuario de sus claims.
- La puntuación se calcula en el servidor desde los distritos y créditos enviados:
  distritos propios ×1000 + créditos + guarniciones ×25 + fortificaciones ×100.
- Las entradas se guardan en la tabla `neo-district-players`, con índice global `ScoreIndex`.
