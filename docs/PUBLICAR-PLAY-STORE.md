# Publicar o MaisEduca na Google Play

O que já está pronto no código:

- `app.json`: package `br.com.maiseduca.app` (**não pode mudar depois de publicado**),
  ícones nativos com a marca, ícone de notificação e permissões desnecessárias bloqueadas.
- `app.config.js`: aplica o `google-services.json` (Firebase) quando ele existe.
- `eas.json`: perfis `preview` (APK para testar no celular) e `production` (AAB para a loja,
  com número de versão incrementado automaticamente pelo EAS).
- Páginas públicas exigidas pela Play Store: `/privacidade` e `/excluir-conta`. No app,
  Perfil → "Política de privacidade" e Perfil → "Excluir minha conta".

## 0. Antes de tudo

- [ ] Trocar o email em `src/constants/legal.ts` (`contatoEmail`) pelo email oficial e publicar
      a web (commit + push). As URLs da política de privacidade e da exclusão de conta são as do
      site na Vercel: `https://<seu-dominio>/privacidade` e `https://<seu-dominio>/excluir-conta`.

## 1. Conta e projeto no Expo (EAS)

```powershell
npx eas-cli@latest login
npx eas-cli@latest init
```

O `init` cria o projeto em expo.dev e grava o `extra.eas.projectId` no `app.json`.
**Sem ele o app não registra push.** Faça commit dessa alteração.

## 2. Variáveis de ambiente do build

O `.env` não vai para o build do EAS, porque está no `.gitignore`. Cadastre as variáveis no EAS,
nos ambientes `preview` e `production`, com visibilidade **plain text**, porque elas ficam
dentro do app de qualquer forma:

```powershell
npx eas-cli@latest env:create --name EXPO_PUBLIC_SUPABASE_URL --value https://rkepblnrlbjykixfipmv.supabase.co --environment preview --environment production --visibility plaintext
npx eas-cli@latest env:create --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value <sb_publishable_...> --environment preview --environment production --visibility plaintext
```

## 3. Firebase (push no Android)

1. Em console.firebase.google.com, crie um projeto e adicione um app **Android**
   com o package `br.com.maiseduca.app`.
2. Baixe o `google-services.json`. Ele **não vai para o git** (está no `.gitignore`).
   Envie-o ao EAS como variável do tipo arquivo:
   ```powershell
   npx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment preview --environment production --visibility secret
   ```
3. No Firebase, vá em *Configurações do projeto → Contas de serviço → Gerar nova chave privada*
   e envie o JSON gerado ao EAS como credencial **FCM V1**:
   ```powershell
   npx eas-cli@latest credentials --platform android
   ```
   No menu, escolha *Google Service Account → Push Notifications (FCM V1)*. Não faça commit desse JSON.

## 4. Supabase: recuperação de senha no app

Em *Authentication → URL Configuration → Redirect URLs*, adicione `maiseduca://reset-password`,
além da URL da web que já existe. Sem isso, o link do email não volta para o app.

## 5. Testar no celular (APK)

```powershell
npx eas-cli@latest build --platform android --profile preview
```

Instale o APK pelo link que aparece no final e teste:

- login e logout;
- chamada, comunicados, ocorrências e relatórios;
- modal de notificações e push recebido com o app fechado (registre uma falta para o responsável);
- recuperação de senha pelo link do email;
- Perfil → Excluir minha conta (abre o email preenchido).

## 6. Build de produção (AAB)

```powershell
npx eas-cli@latest build --platform android --profile production
```

## 7. Google Play Console

1. Crie a conta de desenvolvedor (taxa única) e crie o app "MaisEduca".
2. Preencha:
   - **Política de privacidade**: `https://<seu-dominio>/privacidade`.
   - **Segurança dos dados**: coleta nome, email e identificadores (push); dados de crianças
     (registros escolares); criptografia em trânsito; exclusão por
     `https://<seu-dominio>/excluir-conta`; nada é compartilhado para publicidade.
   - **Exclusão de conta**: URL `https://<seu-dominio>/excluir-conta`.
   - **Público-alvo**: adultos (responsáveis e equipe escolar). O app não é voltado a crianças.
   - **Classificação de conteúdo**: questionário IARC.
   - **Acesso ao app**: a loja exige login de teste para a revisão. Crie uma conta de demonstração
     (por exemplo, um responsável com alunos fictícios) e informe as credenciais no formulário.
   - **Ficha da loja**: ícone 512×512 (`public/icons/icon-512.png`), imagem de destaque 1024×500
     e capturas de tela.
3. Envie o AAB:
   ```powershell
   npx eas-cli@latest submit --platform android --profile production
   ```
   Ele envia para a faixa de **teste interno** como rascunho. A primeira vez pede a chave da
   conta de serviço do Google Play: veja https://expo.fyi/creating-google-service-account.
4. **Conta pessoal nova:** antes de liberar a produção, a Google exige teste fechado com pelo
   menos 12 testadores por 14 dias seguidos.

## Próximas versões

Basta rodar o build `production` e o `submit` de novo. O EAS incrementa o `versionCode` sozinho.
Para mudar a versão visível ("1.0.1"), altere `version` no `app.json`.

## Pendências conhecidas

- O ícone do iOS (`assets/expo.icon`) ainda é o do modelo do Expo. Não afeta o Android.
