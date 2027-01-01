export function DesktopHome({ model, onAction }) {
  if (!model) return null
  if (model.role === 'signed-out') {
    return (
      <main className="desktop-home" aria-label="Home">
        <header className="desktop-home-header">
          <h1>Home</h1>
          <p>Sign in to see your lists, leads, and follow-ups. The map is one page over.</p>
        </header>
        <div className="desktop-home-actions">
          {(model.quickActions || []).filter((action) => action.visible).map((action) => (
            <button key={action.id} type="button" className="desktop-home-action" onClick={() => onAction?.(action.id)}>
              {action.label}
            </button>
          ))}
        </div>
      </main>
    )
  }

  const cards = (model.cards || []).filter((card) => card.visible)
  const actions = (model.quickActions || []).filter((action) => action.visible)

  return (
    <main className="desktop-home" aria-label="Home">
      <header className="desktop-home-header">
        <h1>Home</h1>
        <p>Your lists, leads, and follow-ups. Open the map when you want to work a neighborhood.</p>
      </header>
      <div className="desktop-home-actions">
        {actions.map((action) => (
          <button key={action.id} type="button" className="desktop-home-action" onClick={() => onAction?.(action.id)}>
            {action.label}
          </button>
        ))}
      </div>
      <div className="desktop-home-grid">
        {cards.map((card) => (
          <section key={card.id} className="desktop-home-card" data-home-card={card.id} data-locked={card.locked ? 'true' : 'false'}>
            <header>
              <h2>{card.title}</h2>
              {card.summary ? <p>{card.summary}</p> : null}
            </header>
            {card.loading ? (
              <p className="desktop-home-empty" role="status">{card.loadingText}</p>
            ) : card.empty ? (
              <p className="desktop-home-empty">{card.emptyText}</p>
            ) : (
              <ul>
                {card.items.map((item) => (
                  <li key={item.id}>
                    <span>{item.primary}</span>
                    {item.secondary ? <small>{item.secondary}</small> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </main>
  )
}
