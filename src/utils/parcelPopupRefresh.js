/**
 * The map click clears the open popup before the new card is shown. That
 * clear used to abort the live assessor lookup the click had just started,
 * so the preview card stayed on the cached tile owner.
 *
 * Cancel only when this dismissal is not a newer in-flight click.
 */
export function shouldCancelInFlightParcelLookup({
  previousParcelId,
  clickedParcelId,
  detailsOpen,
  inFlightId,
}) {
  if (previousParcelId == null || clickedParcelId != null || detailsOpen) return false
  return inFlightId == null || inFlightId === previousParcelId
}
