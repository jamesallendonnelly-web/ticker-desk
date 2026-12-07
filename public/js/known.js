// Figures and explanations read from a company's own filing, for checks the tagged data can't settle (docs/statements-standard.md,
// "Read from the filing"). Each entry quotes what the filing says and links to it. Nothing here changes a figure on the page:
// an EPS entry gives the company's stated numerator for the EPS check; a share entry says why diluted shares jumped.
// Keys are period labels as the checks print them (1Q09, FY16 to FY17).
const SEC = 'https://www.sec.gov/Archives/edgar/data/';
export const KNOWN = {
  AXP: {
    eps: {
      '1Q09': {n: 361e6, src: SEC + '4962/000119312510109084/d10q.htm',
        why: 'net income $437M less $72M of preferred dividends and accretion (TARP Capital Purchase Program) and $4M allocated to participating share awards'},
      '2Q09': {n: 102e6, src: SEC + '4962/000095012310072749/c02607e10vq.htm',
        why: 'net income $337M less $212M of accelerated preferred dividend accretion on repurchasing the $3.39B of TARP preferred, $22M of preferred dividends and $1M to participating awards'},
    },
  },
  CRON: {
    split: {
      'FY16 to FY17': {src: SEC + '1656472/000119312518140678/d552281dex992.htm',
        why: 'share issues lifted the basic count from 78.2M to 134.8M, and 2017 was profitable, so diluted (176.8M) counts warrants and options'},
      'FY18 to FY19': {src: SEC + '1656472/000165647220000033/cronosdraftfy2019fsdocvers.htm',
        why: 'on March 8, 2019 Altria bought 149,831,154 new shares for about $1.8B; diluted (342.8M) also counts the Altria warrant'},
    },
  },
  CLPT: {
    split: {
      'FY16 to FY17': {src: SEC + '1285550/000153442418000090/f18-1073.htm',
        why: 'a September 2016 private placement with notes converted into units, then a May 2017 private placement ($12.0M net)'},
    },
  },
  TPB: {
    split: {
      'FY15 to FY16': {src: SEC + '1290677/000156761917000434/h10042130x1_10k.htm',
        why: 'the May 2016 IPO sold 6,210,000 shares, and the PIK toggle notes ($29.0M) and 7% senior notes ($10.1M) converted to equity'},
    },
  },
  NRP: {
    split: {
      'FY20 to FY21': {src: SEC + '1171486/000117148622000021/nrp-20211231.htm',
        why: 'diluted units include the preferred units as converted in 2021; in 2019 and 2020 that would have been antidilutive (basic units stayed about 12.3M)'},
    },
  },
};
