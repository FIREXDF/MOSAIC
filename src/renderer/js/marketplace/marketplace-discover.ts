class MarketplaceDiscover extends GameBananaDiscoverManager {
  private started = false;

  async initialize() {
    if (this.started || !document.querySelector('#discover-content')) return;

    this.started = true;
    this.filters.setupGameBananaSearchEvents();
    await this.loadDiscover();
  }
}

if (typeof window !== 'undefined') {
  window.marketplaceDiscover = new MarketplaceDiscover();
}

export { MarketplaceDiscover };
