export default function SiteHeader({ home = false, settings = false }) {
  const Brand = home ? "h1" : "p";
  return (
    <header id="header" className="site-header">
      <div className="brand-block">
        <Brand className="brand"><a href="/">downloadeverythingfromeverywhere</a></Brand>
        {home && <p className="brand-credit">App by CJ</p>}
      </div>
      <nav aria-label="App" className="app-links">
        <a href="/guide" className="site-guide-link">site guide</a>
        <a href="/desktop/settings" className="settings-link" aria-label="Settings" title="Settings" aria-current={settings ? "page" : undefined}>
          <span aria-hidden="true">⚙</span>
        </a>
      </nav>
    </header>
  );
}
