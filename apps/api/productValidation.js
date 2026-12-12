function validateProductUpdates(updates) {
  const result = { ...updates };

  if (
    result.is_active !== undefined &&
    typeof result.is_active !== "boolean"
  ) {
    return { error: "is_active must be true or false" };
  }

  if (result.category_id !== undefined) {
    if (result.category_id === "" || result.category_id === null) {
      result.category_id = null;
    } else if (typeof result.category_id !== "string") {
      return { error: "Invalid category ID" };
    }
  }

  if (
    result.selling_price !== undefined &&
    (result.selling_price === null || result.selling_price === "")
  ) {
    return { error: "Selling price is required" };
  }

  return { updates: result };
}

module.exports = validateProductUpdates;