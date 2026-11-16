package com.fictionmart.payment;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

@Component
public class OrphanQueueListener {
  @RabbitListener(queues = "reconciliation.backlog")
  public void onBacklog(String payload) {}
}