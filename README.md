# Agente WhatsApp — Ademicon (API oficial da Meta)

Agente que responde no WhatsApp pela **WhatsApp Cloud API oficial**, qualifica o prospect (nome, empresa, objetivo) e busca agendar uma reunião de 20 minutos com o André Juan.

Regras embutidas: **nunca fala valores**, **nunca promete contemplação/prazo**; se pedirem preço, responde que o André apresenta na reunião conforme o perfil.

## Arquivos

- `server.js` — servidor Node.js sem dependências (só módulos nativos)
- `package.json` — `npm start` sobe o servidor
- `.env.example` — modelo das variáveis (sem segredos)

## Variáveis de ambiente

| Variável | O que é |
|---|---|
| `WHATSAPP_TOKEN` | Token de acesso da Meta (Graph API) |
| `WHATSAPP_PHONE_NUMBER_ID` | ID do número cadastrado na Cloud API |
| `WHATSAPP_VERIFY_TOKEN` | Senha que você inventa para verificar o webhook |
| `PORT` | Porta do servidor (o Railway define sozinho) |

## Passo a passo

### 1. Meta for Developers

1. Acesse developers.facebook.com e crie um app do tipo **Empresa**.
2. Adicione o produto **WhatsApp** ao app.
3. Em **WhatsApp → Configuração da API**, copie o **Phone Number ID** e gere um **token de acesso** (para uso contínuo, crie um token permanente de usuário do sistema no Gerenciador de Negócios).
4. Use um **número separado** para a API: número que entra na Cloud API sai do aplicativo comum do celular. Não use o número principal de vendas.
5. Em **WhatsApp → Configuração**, cadastre o webhook depois do deploy (passo 3 abaixo) e assine o campo **messages**.

### 2. Railway

1. Acesse railway.com/new, faça login e crie um projeto a partir deste código (GitHub ou upload).
2. Em **Variables**, cadastre `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` e `WHATSAPP_VERIFY_TOKEN` (invente uma senha e guarde).
3. Faça o deploy e copie a URL pública gerada (algo como `https://seu-app.up.railway.app`).

### 3. Ligar o webhook

1. Na Meta, em **WhatsApp → Configuração → Webhook**, informe:
   - **URL de callback:** `https://seu-app.up.railway.app/webhook`
   - **Token de verificação:** o mesmo valor de `WHATSAPP_VERIFY_TOKEN`
2. Clique em **Verificar e salvar** e assine o campo **messages**.
3. Mande uma mensagem de teste para o número da API e confira a resposta automática.

## Testar local

```bash
node --check server.js          # valida a sintaxe
WHATSAPP_VERIFY_TOKEN=teste PORT=3000 node server.js
# em outro terminal:
curl "http://localhost:3000/webhook?hub.mode=subscribe&hub.verify_token=teste&hub.challenge=123"
# deve responder: 123
```

Sem `WHATSAPP_TOKEN`/`WHATSAPP_PHONE_NUMBER_ID`, o servidor roda e apenas registra no log o que enviaria — bom para testar o fluxo sem conectar conta nenhuma.

## Observações

- O estado das conversas fica em memória; reiniciar o serviço zera as conversas em andamento.
- Para falar primeiro com quem nunca chamou, a Cloud API exige modelo de mensagem aprovado pela Meta. Este agente responde quem chama você.
