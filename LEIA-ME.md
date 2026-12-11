# Kabel Vision — versão 8 (aplicativo instalável, tudo no próprio aparelho)

Inspeção visual com IA para fusíveis, relés, acessórios, poka-yoke e splice. Roda em celular, tablet, PC e óculos (Chrome/Edge).
A análise da imagem e o OCR rodam **dentro do aparelho**; todos os dados ficam **no aparelho**. Nada é enviado para fora.

## Instalar (passo a passo)
1. Abra o endereço do aplicativo no Chrome/Edge do aparelho (primeira vez baixa ~35 MB).
2. Config → "Instalar agora" (ou menu ⋮ → Instalar aplicativo / Adicionar à tela inicial; iPhone: Compartilhar → Adicionar à Tela de Início).
3. Abra o ícone Kabel Vision. Depois disso funciona sem internet.

## Criar as inspeções (famílias e receitas)
1. Receitas → informe o código do chicote e a **Família** (grupo de modelos) → Criar. (Ou importe um projeto do Emdep.)
2. Capture a referência (peça correta), marque as regiões (ou "Sugerir regiões automáticas") e escolha o tipo: visual, texto OCR, texto fixo, fusível.
3. **Ensinar variações de luz**: com peças corretas, fotografe 3 a 6 vezes mudando a luz. O sistema aprende regiões e leituras.
4. Receitas parecidas: **Duplicar** e trocar a referência. **Exportar família** leva todas as receitas a outro aparelho (Importar receita aceita o arquivo).
5. A Qualidade valida a receita; só então ela é liberada para a linha (se "Exigir receita validada" estiver ligado).

## Leitura de texto (OCR)
Tesseract no aparelho: lê etiquetas em qualquer orientação, tolera variação de luz, nunca aprova na dúvida (leitura incerta = não avaliável).

## Ajuste de luz
Automático por inspeção (compara com a referência e corrige o claro/escuro) + aprendizado com várias iluminações.

## Dados e saída 01/00
Cada aparelho tem a sua base. Config → escolher pasta para gravar `<MESA>.txt` (01/00) e os registros por categoria (Chrome/Edge no PC e Android); exportar CSV em qualquer aparelho.

## v8.4
- Varredura de diferença corrigida: tolera variação de luz e pequeno deslocamento da peça (mesma foto não é mais reprovada).
- Autoteste na receita (obrigatório antes da Qualidade validar): testa a referência com variações e ajusta a sensibilidade sozinho.
- Exportar/Importar refeitos: escolher receitas por família, ver tamanho, salvar ou compartilhar; importação com pré-visualização.
