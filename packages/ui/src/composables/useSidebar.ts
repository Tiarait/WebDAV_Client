import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

function matchDesktop(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 801px)').matches;
}

/** Pred hamburger / sidebar-open / sidebar-expanded behavior. */
export function useSidebar() {
  const expanded = ref(false);
  const mobileOpen = ref(false);
  const desktop = ref(matchDesktop());

  watch([expanded, mobileOpen], () => {
    document.body.classList.toggle('sidebar-expanded', expanded.value);
    document.body.classList.toggle('sidebar-open', mobileOpen.value);
  });

  function onResize() {
    desktop.value = matchDesktop();
    if (desktop.value) {
      mobileOpen.value = false;
      document.body.classList.remove('sidebar-open');
    }
  }

  onMounted(() => window.addEventListener('resize', onResize));
  onUnmounted(() => window.removeEventListener('resize', onResize));

  function toggleHamburger() {
    if (matchDesktop()) {
      expanded.value = !expanded.value;
    } else {
      mobileOpen.value = !mobileOpen.value;
    }
  }

  function closeMobile() {
    mobileOpen.value = false;
  }

  const hamburgerOpen = computed(() => (desktop.value ? expanded.value : mobileOpen.value));

  return {
    expanded,
    mobileOpen,
    hamburgerOpen,
    toggleHamburger,
    closeMobile,
  };
}
