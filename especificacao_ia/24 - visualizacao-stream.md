# Visualização no navegador

`nas_view.php` solicita `inline` para PDF e imagens raster (JPEG, PNG, GIF, WebP, BMP e AVIF). `nas_download.php` solicita `attachment`. A apresentação é autorizada no JWT de entrega, sem alterar a identidade, a política ou a preparação da cópia.

O portal-files usa o MIME autorizado no token e mantém GET, HEAD e Range. Cópias preparadas de PDF também admitem inline. Avisos TXT são sempre attachment. HTML, SVG e demais formatos não são liberados inline por esta integração.

A visualização não dispensa identificação, senha, preservação de originais nem auditoria. Formatos de imagem sem preparação suportada continuam sujeitos às restrições do nível configurado. O navegador decide se dispõe de visualizador e pode pedir a senha de um PDF protegido.
