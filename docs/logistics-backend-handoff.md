# Backend: Logistics-only profile completion

The Logistics main category has no subcategories. The category-update API correctly accepts its ID in mainCategories with subCategories: [].

Please update hasServices / profileCompletion.factors.servicesSelected in controllers/auth-controller.js to count this valid Logistics-only selection, and check matching onboarding/completion indicators. It currently requires both arrays to be nonempty, so a rider is incorrectly told “Choose your services” after saving. Keep other category/subcategory validation unchanged.
