/**
 * Folha só no celular. Em tablet e telas grandes (e em janela larga com mouse) o mesmo
 * conteúdo abre como janela central ou menu ancorado. Celular deitado continua folha.
 */
export function isWide(): boolean {
  return (
    typeof matchMedia !== 'undefined' &&
    matchMedia('(min-width: 700px) and (min-height: 600px), (min-width: 1024px) and (hover: hover)').matches
  );
}
