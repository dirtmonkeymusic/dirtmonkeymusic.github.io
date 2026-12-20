// Copies Dirt Monkey's upcoming Bandsintown dates into shows/index.html.
//
// The Shows page already loads the dates live in the browser (js/shows.js).
// This keeps the dates written in the HTML (what search engines, link previews
// and visitors without JavaScript see, and the fallback when Bandsintown is
// down) the same as Bandsintown. It runs from .github/workflows/sync-shows.yml.
//
//   node .github/scripts/sync-shows.mjs              fetch and update the page
//   node .github/scripts/sync-shows.mjs events.json  use a saved answer instead
//
// If Bandsintown fails or answers with something odd, the page is left alone.
import { readFile, writeFile } from "node:fs/promises";

const APP_ID = "058fd24518baf942ef190187dc32fd1e"; // same read-only id as js/shows.js
const ARTIST = "Dirt Monkey";
const ARTIST_PAGE = "https://www.bandsintown.com/a/1202070";
const PAGE = new URL("../../shows/index.html", import.meta.url);
const SITE = "https://dirtmonkey.music";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LIST_START = "<!-- BANDSINTOWN:START -->";
const LIST_END = "<!-- BANDSINTOWN:END -->";

async function fetchEvents() {
  const url = `https://rest.bandsintown.com/artists/${encodeURIComponent(ARTIST)}/events?app_id=${APP_ID}&date=upcoming`;
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Bandsintown answered HTTP ${res.status}`);
  return res.json();
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function httpsUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function withTrigger(link, trigger) {
  const url = httpsUrl(link) || new URL(ARTIST_PAGE);
  url.searchParams.set("trigger", trigger);
  return url.href;
}

// Bandsintown times are the venue's wall clock, so read the parts as written.
function parts(datetime) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(datetime || ""));
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return {
    y, mo, d,
    iso: `${m[1]}-${m[2]}-${m[3]}`,
    local: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`,
    dow: DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()],
    time: `${h % 12 || 12}:${String(mi).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`,
  };
}

// Bandsintown gives no time zone. The zone only decides when a fallback row
// drops off (6 AM the morning after), so a state or province map plus map
// coordinates is close enough.
const ZONES = {
  "America/Los_Angeles": "CA WA OR NV BC",
  "America/Denver": "CO UT NM WY MT AB",
  "America/Phoenix": "AZ",
  "America/Chicago": "TX OK KS NE SD ND MN IA MO AR LA MS AL TN WI IL MB",
  "America/New_York": "NY NJ PA DE MD DC VA WV NC SC GA FL OH MI IN KY ME NH VT MA RI CT ON QC",
  "America/Halifax": "NS NB PE",
  "America/Anchorage": "AK",
  "Pacific/Honolulu": "HI",
};
function zoneFor(venue) {
  const country = String(venue.country || "");
  if (/^(United States|USA|Canada)$/i.test(country)) {
    const region = String(venue.region || "").toUpperCase();
    for (const [zone, list] of Object.entries(ZONES)) if (list.split(" ").includes(region)) return zone;
  }
  const lon = Number(venue.longitude);
  if (!Number.isFinite(lon)) return "America/New_York";
  if (lon < -114.5) return "America/Los_Angeles";
  if (lon < -101.5) return "America/Denver";
  if (lon < -87) return "America/Chicago";
  if (lon < -30) return "America/New_York";
  if (lon < 7.5) return "Europe/London";
  if (lon < 60) return "Europe/Berlin";
  return "Asia/Tokyo";
}

function cityLine(venue) {
  const second = venue.region || venue.country || "";
  return [venue.city, second].filter(Boolean).join(", ") || venue.location || "";
}

function ticketUrl(event) {
  const offers = Array.isArray(event.offers) ? event.offers : [];
  const offer = offers.find((o) => String(o.type).toLowerCase() === "tickets") || offers[0];
  return ((offer && httpsUrl(offer.url)) || httpsUrl(event.url) || new URL(ARTIST_PAGE)).href;
}

// The same markup js/shows.js builds, so the page looks the same before and after it loads.
function row(event) {
  const when = parts(event.datetime);
  const venue = event.venue || {};
  const place = cityLine(venue);
  const headline = String(event.title || "").trim() || venue.name || place || "Dirt Monkey";
  const offers = Array.isArray(event.offers) ? event.offers : [];
  const lineup = (event.lineup || []).filter(Boolean).join(" · ");
  const month = MONTHS[when.mo - 1];
  const where = place || headline;
  const label = `${where}, ${month} ${when.d}`;
  const out = [
    `          <li class="gig" data-show-date="${when.iso}" data-show-tz="${zoneFor(venue)}">`,
    `            <p class="gig-date"><span class="gig-month">${month}</span> <span class="gig-day">${when.d}</span> <span class="gig-dow">${when.dow}</span></p>`,
    `            <div class="gig-body">`,
    `              <h3 class="gig-venue">${esc(headline)}</h3>`,
  ];
  if (place) out.push(`              <p class="gig-city">${esc(place)}</p>`);
  if (lineup) out.push(`              <p class="gig-lineup">${esc(lineup)}</p>`);
  out.push(
    `              <p class="gig-when">${when.dow}, ${month} ${when.d}, ${when.y} · ${when.time}</p>`,
    `              <div class="gig-actions">`,
    `                <a class="btn btn-buy gig-tix" href="${esc(ticketUrl(event))}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`Tickets for ${label}`)}">Tickets</a>`,
  );
  if (httpsUrl(event.url)) {
    const rsvp = offers.length ? "RSVP" : "Notify me";
    const href = withTrigger(event.url, offers.length ? "rsvp_going" : "notify_me");
    out.push(`                <a class="gig-rsvp" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${rsvp} for ${label}`)}">${rsvp}</a>`);
  }
  out.push(`              </div>`, `            </div>`, `          </li>`);
  return out.join("\n");
}

// Event data for search engines (Google's event listings).
function structuredData(events) {
  const graph = events.map((event) => {
    const when = parts(event.datetime);
    const venue = event.venue || {};
    const item = {
      "@type": "MusicEvent",
      name: String(event.title || "").trim() || `Dirt Monkey at ${venue.name || cityLine(venue)}`,
      startDate: when.local,
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      url: `${SITE}/shows/`,
      image: `${SITE}/assets/share-card-2.jpg`,
      performer: { "@type": "MusicGroup", name: "Dirt Monkey", url: `${SITE}/` },
      location: {
        "@type": "Place",
        name: venue.name || cityLine(venue),
        address: {
          "@type": "PostalAddress",
          streetAddress: venue.street_address || undefined,
          addressLocality: venue.city || undefined,
          addressRegion: venue.region || undefined,
          postalCode: venue.postal_code || undefined,
          addressCountry: venue.country || undefined,
        },
      },
      offers: { "@type": "Offer", url: ticketUrl(event), availability: event.sold_out ? "https://schema.org/SoldOut" : "https://schema.org/InStock" },
    };
    return item;
  });
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return `<script type="application/ld+json" data-shows-ld>${json}</script>`;
}

function countText(n) {
  return n === 0 ? "No upcoming shows" : n === 1 ? "1 upcoming show" : `${n} upcoming shows`;
}

function replaceOnce(html, pattern, replacement, what) {
  if (!pattern.test(html)) throw new Error(`shows/index.html: could not find ${what}`);
  return html.replace(pattern, replacement);
}

async function main() {
  const file = process.argv[2];
  const data = file ? JSON.parse(await readFile(file, "utf8")) : await fetchEvents();
  if (!Array.isArray(data)) throw new Error(`Bandsintown: ${(data && (data.message || data.errorMessage)) || "unexpected answer"}`);
  const events = data
    .filter((e) => e && parts(e.datetime))
    .sort((a, b) => String(a.datetime).localeCompare(String(b.datetime)));
  if (events.length !== data.length) throw new Error("Bandsintown: an event has no usable date");

  let html = await readFile(PAGE, "utf8");
  const before = html;
  const rows = events.map(row).join("\n");
  html = replaceOnce(
    html,
    new RegExp(`${LIST_START}[\\s\\S]*?${LIST_END}`),
    `${LIST_START}\n${rows}${rows ? "\n" : ""}          ${LIST_END}`,
    "the BANDSINTOWN markers",
  );
  html = replaceOnce(html, /(<p class="bit-count" data-bit-count>)[^<]*(<\/p>)/, `$1${countText(events.length)}$2`, "the show count");
  html = replaceOnce(html, /(<p class="shows-empty" data-shows-empty)( hidden)?>/, `$1${events.length ? " hidden" : ""}>`, "the empty message");
  html = replaceOnce(html, /<script type="application\/ld\+json" data-shows-ld>[\s\S]*?<\/script>/, structuredData(events), "the shows structured data");

  if (html === before) {
    console.log(`No change: ${countText(events.length).toLowerCase()}.`);
    return;
  }
  await writeFile(PAGE, html);
  console.log(`Updated shows/index.html: ${countText(events.length).toLowerCase()}.`);
  for (const e of events) console.log(`  ${parts(e.datetime).iso}  ${e.venue?.name || ""}, ${cityLine(e.venue || {})}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
