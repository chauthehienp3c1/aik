package com.fictionmart.order;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Min;

public record OrderRequest(@NotBlank String customerRef, @Min(1) int amountCents) {}