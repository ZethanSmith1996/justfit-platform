
// JustFit — Shared Storefront Components

const header = document.querySelector("#site-header");
const footer = document.querySelector("#site-footer");

if (header) {
    header.innerHTML = `
        <header class="site-header">
            <div class="container header-inner">

                <button class="menu-toggle"
                    aria-label="Toggle navigation"
                    aria-controls="main-nav"
                    aria-expanded="false">
                    ☰
                </button>

                <a href="index.html" class="logo"
                    aria-label="JustFit homepage">
                    Just<span>Fit</span>
                </a>

                <nav class="main-nav" id="main-nav"
                    aria-label="Main navigation">
                    <a href="catalogue.html?category=men">Men</a>
                    <a href="catalogue.html?category=women">Women</a>
                    <a href="catalogue.html?category=accessories">Accessories</a>
                    <a href="catalogue.html?collection=new">New In</a>
                    <a href="catalogue.html?collection=sale">Sale</a>
                </nav>

                <div class="header-actions">
                    <form class="search-form"
                        action="catalogue.html" method="get">
                        <input type="search" name="search"
                            placeholder="Search products..."
                            aria-label="Search products">
                    </form>

                    <a href="basket.html">Basket</a>
                    <a href="login.html">Account</a>
                </div>

            </div>
        </header>
    `;

    const menuToggle = header.querySelector(".menu-toggle");
    const navigation = header.querySelector(".main-nav");

    menuToggle.addEventListener("click", () => {
        const isOpen = navigation.classList.toggle("is-open");

        menuToggle.setAttribute(
            "aria-expanded",
            String(isOpen)
        );
    });
}

if (footer) {
    footer.innerHTML = `
        <footer class="site-footer">
            <div class="container footer-inner">

                <a href="index.html" class="logo"
                    aria-label="JustFit homepage">
                    Just<span>Fit</span>
                </a>

                <nav class="footer-links"
                    aria-label="Footer navigation">
                    <a href="information.html?page=about">About Us</a>
                    <a href="information.html?page=delivery">Delivery & Returns</a>
                    <a href="information.html?page=faq">FAQs</a>
                    <a href="information.html?page=contact">Contact Us</a>
                    <a href="information.html?page=privacy">Privacy Policy</a>
                    <a href="information.html?page=terms">Terms & Conditions</a>
                </nav>

            </div>
        </footer>
    `;
}
