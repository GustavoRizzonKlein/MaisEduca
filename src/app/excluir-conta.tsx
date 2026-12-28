import { ThemedText } from '@/components/themed-text';
import { ContatoLink, Item, LegalPage, LegalSection, P } from '@/components/legal/legal-page';

/**
 * Exclusão de conta (pública, sem login). A Google Play exige um link na web para pedir
 * a exclusão. As contas são gerenciadas pela direção, então a exclusão é feita a pedido.
 */
export default function ExcluirContaScreen() {
  return (
    <LegalPage title="Excluir conta">
      <LegalSection title="Como pedir a exclusão">
        <P>As contas do MaisEduca são criadas e gerenciadas pela direção da escola. Para excluir a sua:</P>
        <Item>No app, abra Perfil e toque em &quot;Excluir minha conta&quot;; ou</Item>
        <Item>Envie um e-mail a partir do endereço cadastrado na sua conta para o contato abaixo, com o assunto &quot;Excluir conta MaisEduca&quot;; ou</Item>
        <Item>Peça diretamente à direção da escola.</Item>
        <ContatoLink subject="Excluir conta MaisEduca" />
        <P>Confirmamos o pedido e concluímos a exclusão em até 15 dias.</P>
      </LegalSection>

      <LegalSection title="O que é apagado">
        <Item>Sua conta de acesso (nome, e-mail e perfil).</Item>
        <Item>Identificadores de notificação dos seus aparelhos e navegadores.</Item>
        <Item>Suas preferências e sua caixa de notificações.</Item>
      </LegalSection>

      <LegalSection title="O que pode ser mantido">
        <P>
          Registros escolares dos alunos (como frequência e ocorrências) pertencem à escola e podem ser mantidos
          pelo prazo exigido por lei. Antes da exclusão de um responsável, a direção transfere os alunos para outro
          responsável.
        </P>
      </LegalSection>

      <ThemedText type="caption" themeColor="textMuted">MaisEduca</ThemedText>
    </LegalPage>
  );
}
