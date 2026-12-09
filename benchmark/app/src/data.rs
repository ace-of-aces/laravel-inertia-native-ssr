//! The data that the pages render, made up but deterministic: the same request gets the same props, every time and with
//! every renderer. It stands in for the database queries of a real application, which would cost both renderers the same.

use serde_json::{Value, json};

/// "Now", for the timestamps in the data and the relative times that the pages show. It's fixed, so that every render
/// of a page is the same.
pub const NOW: &str = "2026-11-30T12:00:00Z";
const NOW_TS: i64 = days_from_civil(2026, 11, 30) * 86_400 + 12 * 3600;

const FIRST_NAMES: [&str; 32] = [
    "Taylor", "Jess", "Nuno", "Dries", "Mohamed", "Freek", "Caleb", "Aaron", "Povilas", "Ashley", "Liam", "Sofia",
    "Mia", "Noah", "Emma", "Lucas", "Olivia", "Yuki", "Amara", "Mateo", "Chloe", "Ivan", "Leila", "Omar", "Priya",
    "Hana", "Jonas", "Elif", "Kofi", "Zoe", "Rafael", "Ingrid",
];
const LAST_NAMES: [&str; 32] = [
    "Otwell",
    "Archer",
    "Maduro",
    "Vints",
    "Said",
    "Van der Herten",
    "Porzio",
    "Francis",
    "Korop",
    "Hindle",
    "Becker",
    "Rossi",
    "Nakamura",
    "Okafor",
    "Silva",
    "Novak",
    "Larsen",
    "Kowalski",
    "Dubois",
    "Haddad",
    "Chen",
    "Ivanova",
    "Mensah",
    "Fischer",
    "Moreau",
    "Garcia",
    "Kaya",
    "Lindqvist",
    "Patel",
    "Tanaka",
    "Andersen",
    "Costa",
];
const CATEGORIES: [&str; 8] = [
    "Audio",
    "Cameras",
    "Computers",
    "Gaming",
    "Home",
    "Outdoor",
    "Wearables",
    "Accessories",
];
const BRANDS: [&str; 10] = [
    "Northwind",
    "Acme",
    "Globex",
    "Initech",
    "Umbrella",
    "Hooli",
    "Soylent",
    "Stark",
    "Wayne",
    "Tyrell",
];
const ADJECTIVES: [&str; 16] = [
    "Wireless", "Compact", "Ultra", "Pro", "Smart", "Portable", "Classic", "Rugged", "Studio", "Slim", "Modular",
    "Quantum", "Hybrid", "Active", "Lite", "Max",
];
const NOUNS: [&str; 16] = [
    "Headphones",
    "Speaker",
    "Camera",
    "Laptop",
    "Monitor",
    "Keyboard",
    "Mouse",
    "Router",
    "Watch",
    "Tablet",
    "Drone",
    "Lamp",
    "Backpack",
    "Charger",
    "Controller",
    "Earbuds",
];
const TAGS: [&str; 12] = [
    "bestseller",
    "new",
    "eco",
    "limited",
    "bundle",
    "refurbished",
    "gift",
    "premium",
    "sale",
    "exclusive",
    "travel",
    "office",
];
const COLORS: [&str; 8] = ["black", "white", "silver", "navy", "red", "green", "sand", "graphite"];
const COUNTRIES: [&str; 10] = ["US", "DE", "GB", "FR", "NL", "JP", "BR", "IN", "AU", "CA"];
const REGIONS: [&str; 5] = [
    "North America",
    "Europe",
    "Asia Pacific",
    "Latin America",
    "Middle East & Africa",
];
const CHANNELS: [&str; 4] = ["Web", "Mobile", "Marketplace", "Retail"];
const STATUSES: [&str; 5] = ["paid", "pending", "shipped", "refunded", "cancelled"];
const WORDS: [&str; 64] = [
    "application",
    "request",
    "server",
    "render",
    "component",
    "latency",
    "cache",
    "queue",
    "deploy",
    "runtime",
    "memory",
    "thread",
    "worker",
    "bundle",
    "module",
    "router",
    "session",
    "response",
    "template",
    "database",
    "index",
    "query",
    "schema",
    "event",
    "listener",
    "signal",
    "process",
    "binary",
    "compile",
    "optimize",
    "measure",
    "profile",
    "the",
    "a",
    "and",
    "with",
    "without",
    "every",
    "each",
    "into",
    "from",
    "before",
    "after",
    "while",
    "because",
    "when",
    "fast",
    "small",
    "reliable",
    "simple",
    "careful",
    "modern",
    "native",
    "isolated",
    "shared",
    "async",
    "typed",
    "predictable",
    "user",
    "page",
    "browser",
    "network",
    "framework",
    "developer",
];
const SNIPPETS: [(&str, &str); 4] = [
    (
        "rust",
        "pub async fn show(Params(id): Params<u64>) -> laravel::Result<Page> {\n    let post = Post::find_or_fail(id).await?;\n\n    Ok(inertia::render(\"Posts/Show\", props! { post }))\n}",
    ),
    (
        "ts",
        "export function useDebounced<T>(value: T, delay = 300): T {\n    const [debounced, setDebounced] = useState(value);\n\n    useEffect(() => {\n        const timer = setTimeout(() => setDebounced(value), delay);\n        return () => clearTimeout(timer);\n    }, [value, delay]);\n\n    return debounced;\n}",
    ),
    (
        "php",
        "Route::get('/posts/{post}', function (Post $post) {\n    return Inertia::render('Posts/Show', [\n        'post' => $post->load('author', 'comments'),\n    ]);\n});",
    ),
    (
        "bash",
        "cargo build --release\nnpm run build:ssr\nINERTIA_SSR=true ./target/release/app",
    ),
];

/// SplitMix64: small, fast, and good enough for made-up data.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(seed ^ 0x9E37_79B9_7F4A_7C15)
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }

    fn between(&mut self, low: i64, high: i64) -> i64 {
        low + self.below((high - low + 1) as u64) as i64
    }

    fn float(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }

    fn chance(&mut self, p: f64) -> bool {
        self.float() < p
    }

    fn pick<T: Copy>(&mut self, items: &[T]) -> T {
        items[self.below(items.len() as u64) as usize]
    }

    fn name(&mut self) -> String {
        format!("{} {}", self.pick(&FIRST_NAMES), self.pick(&LAST_NAMES))
    }

    fn sentence(&mut self, min: i64, max: i64) -> String {
        let count = self.between(min, max);
        let mut words: Vec<String> = (0..count).map(|_| self.pick(&WORDS).to_owned()).collect();
        let first = &mut words[0];
        *first = first[..1].to_uppercase() + &first[1..];

        words.join(" ") + "."
    }

    fn paragraph(&mut self, sentences: i64) -> String {
        (0..sentences)
            .map(|_| self.sentence(8, 18))
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// A timestamp up to `seconds` before "now".
    fn past(&mut self, seconds: i64) -> String {
        iso(NOW_TS - self.between(60, seconds))
    }
}

pub fn current_user() -> Value {
    json!({
        "id": 1,
        "name": "Taylor Otwell",
        "email": "taylor@example.com",
        "role": "Owner",
        "team": "Acme Commerce",
        "avatarColor": "#f53003",
    })
}

pub fn navigation() -> Value {
    json!([
        { "label": "Dashboard", "href": "/", "icon": "layout-dashboard" },
        { "label": "Products", "href": "/products", "icon": "package", "badge": 240 },
        { "label": "Orders", "href": "/", "icon": "shopping-cart", "badge": 12 },
        { "label": "Reports", "href": "/reports/sales", "icon": "bar-chart" },
        { "label": "Blog", "href": "/blog/rendering-pages-on-the-server", "icon": "newspaper" },
        { "label": "Settings", "href": "/settings/profile", "icon": "settings" },
    ])
}

pub fn notifications() -> Value {
    let mut rng = Rng::new(7);
    let kinds = ["order", "review", "stock", "payout", "comment"];

    (0..8)
        .map(|id| {
            json!({
                "id": id + 1,
                "kind": rng.pick(&kinds),
                "title": rng.sentence(3, 6),
                "createdAt": rng.past(3 * 86_400),
                "read": rng.chance(0.4),
            })
        })
        .collect()
}

pub fn dashboard() -> Value {
    let mut rng = Rng::new(1);
    let days = 180;

    let series: Vec<Value> = (0..days)
        .map(|day| {
            let trend = 1.0 + day as f64 / days as f64 * 0.6;
            let weekly = 1.0 + 0.25 * ((day % 7) as f64 / 7.0 * std::f64::consts::TAU).sin();
            let visitors = (2400.0 * trend * weekly * (0.85 + rng.float() * 0.3)) as i64;
            let orders = (visitors as f64 * (0.028 + rng.float() * 0.012)) as i64;

            json!({
                "date": &iso(NOW_TS - (days - day) * 86_400)[..10],
                "visitors": visitors,
                "orders": orders,
                "revenue": orders * rng.between(4_500, 9_500),
                "refunds": rng.between(0, orders / 12) * rng.between(3_000, 8_000),
            })
        })
        .collect();

    let orders: Vec<Value> = (0..30).map(|i| order(&mut rng, 10_482 - i)).collect();

    let top_products: Vec<Value> = (0..12)
        .map(|i| {
            let mut product = product(&mut rng, i + 1);
            product["unitsSold"] = json!(rng.between(120, 2_400));
            product["trend"] = json!((0..14).map(|_| rng.between(10, 100)).collect::<Vec<_>>());
            product
        })
        .collect();

    let actions = ["created", "updated", "refunded", "shipped", "commented on", "archived"];
    let subjects = ["order", "product", "invoice", "customer", "discount", "post"];
    let activity: Vec<Value> = (0..25)
        .map(|i| {
            json!({
                "id": i + 1,
                "actor": rng.name(),
                "action": rng.pick(&actions),
                "subject": format!("{} #{}", rng.pick(&subjects), rng.between(1_000, 9_999)),
                "createdAt": rng.past(2 * 86_400),
            })
        })
        .collect();

    json!({
        "series": series,
        "orders": orders,
        "topProducts": top_products,
        "activity": activity,
        "goals": [
            { "label": "Monthly revenue", "current": 18_420_000, "target": 25_000_000, "unit": "money" },
            { "label": "New customers", "current": 1_284, "target": 1_500, "unit": "count" },
            { "label": "Conversion rate", "current": 3.4, "target": 4.0, "unit": "percent" },
            { "label": "Support tickets closed", "current": 412, "target": 400, "unit": "count" },
        ],
    })
}

pub fn catalog() -> Vec<Value> {
    let mut rng = Rng::new(2);

    (1..=240).map(|id| product(&mut rng, id)).collect()
}

pub fn product_page(id: u64) -> Option<Value> {
    let catalog = catalog();
    let mut product = catalog.get((id as usize).checked_sub(1)?)?.clone();
    let mut rng = Rng::new(1_000 + id);

    let description = format!(
        "## Overview\n\n{}\n\n{}\n\n## Highlights\n\n{}\n\n## In the box\n\n{}\n\n> {}\n",
        rng.paragraph(4),
        rng.paragraph(3),
        (0..6)
            .map(|_| format!("- **{}** {}", rng.pick(&ADJECTIVES), rng.sentence(6, 12)))
            .collect::<Vec<_>>()
            .join("\n"),
        (0..4)
            .map(|i| format!("{}. {}", i + 1, rng.sentence(3, 6)))
            .collect::<Vec<_>>()
            .join("\n"),
        rng.sentence(10, 16),
    );
    product["description"] = json!(description);

    product["specs"] = (0..18)
        .map(|i| json!({ "group": (["General", "Connectivity", "Power", "Dimensions"][i % 4]), "label": rng.sentence(1, 3).trim_end_matches('.').to_owned(), "value": format!("{} {}", rng.between(1, 999), rng.pick(&["mm", "g", "h", "W", "GB", "Hz"])) }))
        .collect();

    let sku = product["sku"].as_str().unwrap_or_default().to_owned();
    let colors: Vec<String> = serde_json::from_value(product["colors"].clone()).unwrap_or_default();
    let mut variants = Vec::new();
    for size in ["S", "M", "L", "XL"] {
        for color in &colors {
            variants.push(json!({
                "size": size,
                "color": color,
                "stock": rng.between(0, 40),
                "sku": format!("{sku}-{size}-{}", color[..3].to_uppercase()),
            }));
        }
    }
    product["variants"] = json!(variants);

    let reviews: Vec<Value> = (0..48)
        .map(|i| {
            json!({
                "id": i + 1,
                "author": rng.name(),
                "rating": ([5, 5, 5, 4, 4, 4, 3, 2, 1][rng.below(9) as usize]),
                "title": rng.sentence(3, 7),
                "body": ({ let sentences = rng.between(1, 4); rng.paragraph(sentences) }),
                "createdAt": rng.past(400 * 86_400),
                "helpful": rng.between(0, 120),
                "verified": rng.chance(0.75),
            })
        })
        .collect();

    let category = product["category"].clone();
    let related: Vec<Value> = catalog
        .iter()
        .filter(|other| other["category"] == category && other["id"] != product["id"])
        .take(8)
        .cloned()
        .collect();

    Some(json!({ "product": product, "reviews": reviews, "related": related }))
}

pub fn article(slug: &str) -> Value {
    let mut rng = Rng::new(
        slug.bytes()
            .fold(3, |hash, byte| hash.wrapping_mul(31).wrapping_add(byte as u64)),
    );
    let mut body = String::new();

    for section in 0..8 {
        body.push_str(&format!("## {}\n\n", rng.sentence(3, 6).trim_end_matches('.')));
        body.push_str(&format!(
            "{} Use `{}` and *{}* to make it **{}**. See [the documentation](https://example.com/docs/{}).\n\n",
            rng.paragraph(4),
            rng.pick(&WORDS),
            rng.pick(&WORDS),
            rng.pick(&WORDS),
            rng.pick(&WORDS),
        ));

        for _ in 0..rng.between(1, 2) {
            body.push_str(&format!(
                "### {}\n\n{}\n\n",
                rng.sentence(2, 5).trim_end_matches('.'),
                rng.paragraph(3)
            ));
        }

        match section % 4 {
            0 => {
                let (language, code) = SNIPPETS[(section / 4 * 2) % SNIPPETS.len()];
                body.push_str(&format!("```{language}\n{code}\n```\n\n"));
            }
            1 => {
                for _ in 0..5 {
                    body.push_str(&format!("- {}\n", rng.sentence(5, 12)));
                }
                body.push('\n');
            }
            2 => {
                body.push_str("| Renderer | Median | p99 | Memory |\n| --- | ---: | ---: | ---: |\n");
                for renderer in ["Node", "V8 in-process", "Client only"] {
                    body.push_str(&format!(
                        "| {renderer} | {} ms | {} ms | {} MB |\n",
                        rng.between(2, 30),
                        rng.between(30, 120),
                        rng.between(40, 300)
                    ));
                }
                body.push('\n');
            }
            _ => {
                let (language, code) = SNIPPETS[(section / 4 * 2 + 1) % SNIPPETS.len()];
                body.push_str(&format!("> {}\n\n```{language}\n{code}\n```\n\n", rng.sentence(10, 18)));
            }
        }
    }

    // A thread of comments, as a flat list that the page nests...
    let mut comments: Vec<Value> = Vec::new();
    for id in 1..=72_i64 {
        let parent = if id > 4 && rng.chance(0.6) {
            Some(rng.between(1, id - 1))
        } else {
            None
        };
        comments.push(json!({
            "id": id,
            "parentId": parent,
            "author": rng.name(),
            "body": ({ let sentences = rng.between(1, 3); rng.paragraph(sentences) }),
            "createdAt": rng.past(30 * 86_400),
            "likes": rng.between(0, 64),
        }));
    }

    json!({
        "article": {
            "slug": slug,
            "title": "Rendering pages on the server, without a Node process",
            "excerpt": rng.paragraph(2),
            "author": { "name": rng.name(), "role": "Staff Engineer" },
            "publishedAt": rng.past(10 * 86_400),
            "tags": ["ssr", "v8", "rust", "inertia", "performance"],
            "body": body,
        },
        "comments": comments,
    })
}

pub fn sales_report() -> Value {
    let mut rng = Rng::new(4);
    let lines: Vec<Value> = (0..720)
        .map(|i| {
            let units = rng.between(1, 40);
            let price = rng.between(1_500, 60_000);
            let revenue = units * price;

            json!({
                "id": i + 1,
                "date": &iso(NOW_TS - rng.between(0, 364) * 86_400)[..10],
                "region": rng.pick(&REGIONS),
                "channel": rng.pick(&CHANNELS),
                "category": rng.pick(&CATEGORIES),
                "rep": rng.name(),
                "units": units,
                "revenue": revenue,
                "cost": (revenue as f64 * (0.45 + rng.float() * 0.3)) as i64,
            })
        })
        .collect();

    json!({
        "lines": lines,
        "targets": REGIONS.iter().map(|region| json!({ "region": region, "target": rng.between(80_000_000, 160_000_000) })).collect::<Vec<_>>(),
    })
}

pub fn profile_settings() -> Value {
    let mut rng = Rng::new(5);

    json!({
        "profile": {
            "name": "Taylor Otwell",
            "email": "taylor@example.com",
            "bio": rng.paragraph(2),
            "timezone": "Europe/Berlin",
            "locale": "en-US",
        },
        "timezones": [
            "UTC", "Europe/London", "Europe/Berlin", "Europe/Paris", "Europe/Madrid", "Europe/Rome", "Europe/Warsaw",
            "Europe/Istanbul", "Africa/Cairo", "Africa/Lagos", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore",
            "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney", "Pacific/Auckland", "America/Sao_Paulo",
            "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Anchorage",
            "Pacific/Honolulu",
        ],
        "sessions": (0..4).map(|i| json!({
            "id": i + 1,
            "device": (["MacBook Pro", "iPhone 17", "Firefox on Linux", "iPad Air"][i]),
            "ip": format!("192.168.{}.{}", rng.between(0, 255), rng.between(1, 254)),
            "lastActive": rng.past(14 * 86_400),
            "current": i == 0,
        })).collect::<Vec<_>>(),
        "preferences": {
            "emailDigest": "weekly",
            "orderAlerts": true,
            "lowStockAlerts": true,
            "marketing": false,
        },
    })
}

fn product(rng: &mut Rng, id: i64) -> Value {
    let price = rng.between(9, 1_899) * 100 + 99;
    let colors: Vec<&str> = (0..rng.between(1, 4))
        .map(|_| rng.pick(&COLORS))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    let tags: Vec<&str> = (0..rng.between(0, 3))
        .map(|_| rng.pick(&TAGS))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    let name = format!("{} {} {}", rng.pick(&BRANDS), rng.pick(&ADJECTIVES), rng.pick(&NOUNS));

    json!({
        "id": id,
        "name": name,
        "sku": format!("SKU-{:05}", id * 37 % 100_000),
        "category": rng.pick(&CATEGORIES),
        "price": price,
        "compareAtPrice": rng.chance(0.25).then(|| price + rng.between(10, 300) * 100),
        "rating": (rng.between(25, 50) as f64) / 10.0,
        "reviewCount": rng.between(0, 2_400),
        "stock": rng.between(0, 500),
        "colors": colors,
        "tags": tags,
        "createdAt": rng.past(720 * 86_400),
        "featured": rng.chance(0.1),
    })
}

fn order(rng: &mut Rng, number: i64) -> Value {
    let items: Vec<Value> = (0..rng.between(1, 4))
        .map(|_| {
            json!({
                "name": format!("{} {}", rng.pick(&ADJECTIVES), rng.pick(&NOUNS)),
                "quantity": rng.between(1, 3),
                "price": rng.between(9, 899) * 100 + 99,
            })
        })
        .collect();
    let total: i64 = items
        .iter()
        .map(|item| item["quantity"].as_i64().unwrap() * item["price"].as_i64().unwrap())
        .sum();
    let name = rng.name();

    json!({
        "id": number,
        "number": format!("#{number}"),
        "customer": {
            "name": name,
            "email": format!("{}@example.com", name.to_lowercase().replace(' ', ".")),
        },
        "items": items,
        "total": total,
        "currency": "USD",
        "status": rng.pick(&STATUSES),
        "channel": rng.pick(&CHANNELS),
        "country": rng.pick(&COUNTRIES),
        "createdAt": rng.past(3 * 86_400),
    })
}

/// A Unix timestamp as an ISO 8601 date and time, in UTC.
fn iso(timestamp: i64) -> String {
    let (days, seconds) = (timestamp.div_euclid(86_400), timestamp.rem_euclid(86_400));
    let (year, month, day) = civil_from_days(days);

    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        seconds / 3600,
        seconds % 3600 / 60,
        seconds % 60
    )
}

// Howard Hinnant's algorithms, from http://howardhinnant.github.io/date_algorithms.html.

const fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year - era * 400;
    let doy = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;

    era * 146_097 + doe - 719_468
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };

    (yoe + era * 400 + i64::from(month <= 2), month, day)
}
