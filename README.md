# MTG Vault

Your Magic: The Gathering cards: what you own and what it's worth, master sets (foils too, if you like), tournament
decks and your own, the hunt for what you need, and the shop. The Magic version of the new Card Vault.

Live at **https://swithers21.github.io/mtg-vault/**. Add it to your home screen from Safari's Share menu, or install it
from Chrome or Edge's address bar.

Where the data comes from, each night (`.github/workflows/nightly.yml`):

- **TCGplayer's catalog and prices**, from [TCGCSV](https://tcgcsv.com), a free mirror of TCGplayer's API
  (`tools/update_tcgcsv.py`, `tools/build_data.py`).
- **Japanese printings and their pictures** from [Scryfall](https://scryfall.com) (weekly), and their prices from
  CardTrader's Japanese listings in dollars, when the `CARDTRADER_TOKEN` secret is set (`tools/build_ja.py`).
- **Tournament decks**: the top 8s of MTGO's Challenges and Melee's events over the last month, from
  [MTGODecklistCache](https://github.com/Jiliac/MTGODecklistCache), with archetypes named by
  [MTGOFormatData](https://github.com/Badaro/MTGOFormatData) (`tools/build_decks.py`).

Graded prices come from PriceCharting with your own key (Settings), and grading fees from Card Vault's nightly list.
Sync between devices goes through your Google Drive (its own file, "MTG Vault sync.json"), with MTG Vault's own
Google sign-in (`oauth.html`), kept apart from Card Vault's. It uses the same Google sign-in client as Card Vault, which
lists https://swithers21.github.io/mtg-vault/oauth.html among its authorized redirect addresses.

Tests: `cd tests && python -m unittest discover` (needs Playwright and Pillow).

Magic: The Gathering is a trademark of Wizards of the Coast. Card pictures are TCGplayer's and Scryfall's. MTG Vault
isn't produced by or endorsed by Wizards of the Coast.
