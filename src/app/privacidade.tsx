import { router, type Href } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ContatoLink, Item, LegalPage, LegalSection, P } from '@/components/legal/legal-page';
import { LEGAL } from '@/constants/legal';

/** Política de Privacidade (pública, sem login). URL usada na ficha da Google Play. */
export default function PrivacidadeScreen() {
  return (
    <LegalPage title="Política de Privacidade">
      <LegalSection title="Quem somos">
        <P>
          O MaisEduca é um aplicativo de comunicação e acompanhamento escolar usado por direção, professores,
          professores de apoio e responsáveis. O controlador dos dados, nos termos da Lei Geral de Proteção de
          Dados (Lei 13.709/2018 – LGPD), é a {LEGAL.controlador}.
        </P>
      </LegalSection>

      <LegalSection title="Dados que tratamos">
        <Item>Dados de conta: nome, e-mail e perfil de acesso (direção, professor, apoio ou responsável).</Item>
        <Item>Dados escolares dos alunos: nome, turma, vínculo com responsáveis e professores, frequência (chamadas), ocorrências, agenda e observações pedagógicas.</Item>
        <Item>Comunicação: comunicados, confirmações de leitura e notificações enviadas no app.</Item>
        <Item>Dados técnicos para notificações: identificador de push do aparelho ou do navegador e o tipo de navegador.</Item>
        <P>
          Não coletamos localização, contatos, fotos, áudio nem dados de pagamento, e não exibimos anúncios.
        </P>
      </LegalSection>

      <LegalSection title="Dados de crianças e adolescentes">
        <P>
          Os dados dos alunos são cadastrados pela escola e tratados no melhor interesse da criança e do adolescente
          (art. 14 da LGPD), apenas para fins educacionais e de comunicação entre escola e família. Alunos não
          possuem conta no app; o acesso é feito pelos responsáveis e pela equipe escolar.
        </P>
      </LegalSection>

      <LegalSection title="Para que usamos os dados">
        <Item>Permitir o acesso de cada pessoa apenas aos alunos e turmas com que tem vínculo.</Item>
        <Item>Registrar chamadas, ocorrências e a rotina escolar.</Item>
        <Item>Enviar comunicados e avisos (por exemplo, faltas) dentro do app e por notificação push.</Item>
        <Item>Gerar relatórios de frequência para a direção.</Item>
      </LegalSection>

      <LegalSection title="Compartilhamento">
        <P>
          Não vendemos nem compartilhamos dados para publicidade. Os dados são armazenados e processados por
          fornecedores que atuam como operadores: Supabase (banco de dados e autenticação), Vercel (hospedagem da
          versão web) e os serviços de notificação do sistema (Google Firebase Cloud Messaging, Apple Push
          Notification Service, Mozilla e Expo), que recebem apenas o conteúdo do aviso e o identificador do aparelho.
        </P>
      </LegalSection>

      <LegalSection title="Segurança e retenção">
        <P>
          A comunicação é criptografada (HTTPS) e cada usuário só acessa os dados permitidos pelo seu perfil.
          Os dados são mantidos enquanto a conta estiver ativa ou enquanto a escola precisar deles para cumprir
          obrigações legais (por exemplo, registros de frequência). Identificadores de notificação são apagados
          ao sair da conta ou quando deixam de ser válidos.
        </P>
      </LegalSection>

      <LegalSection title="Seus direitos">
        <P>
          Você pode solicitar acesso, correção, portabilidade ou exclusão dos seus dados, e revogar consentimentos,
          pelo e-mail abaixo ou pela direção da escola. As notificações podem ser desativadas a qualquer momento
          nas configurações do aparelho ou do navegador.
        </P>
        <ThemedText type="link" accessibilityRole="link" onPress={() => router.push('/excluir-conta' as Href)}>
          Como excluir minha conta
        </ThemedText>
      </LegalSection>

      <LegalSection title="Contato">
        <P>Dúvidas sobre privacidade ou para exercer seus direitos:</P>
        <ContatoLink subject="Privacidade - MaisEduca" />
      </LegalSection>
    </LegalPage>
  );
}
